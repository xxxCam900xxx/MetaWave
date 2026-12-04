import io
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from history import mark_played, unseen
from llm_client import LLMError, NewsItem, OUTRO, generate_script
from markets import fetch_quote
from program import DEFAULTS, select_program
from scheduler import ZONE
from speech import clean
from weather import fetch_weather


class ProgramTests(unittest.TestCase):
    def test_week_plan_selects_all_slots_and_uses_zurich_time(self):
        topics = [NewsItem("Tech KI Software kuriose Panne", "Details", "Quelle")]
        expected = [
            ["wetter_woche", "tech_markt_radar", "klugscheisser_60s", "boersen_update"],
            ["wetter_woche", "morgen_kompass", "realitaets_check", "boersen_update"],
            ["wetter_woche", "klugscheisser_60s", "presseschau_absurd", "boersen_update"],
            ["wetter_woche", "morgen_kompass", "kleiner_weltuntergang", "boersen_update"],
            ["wetter_woche", "morgen_kompass", "realitaets_check", "boersen_update"],
            ["wetter_woche", "deep_dive", "presseschau_absurd", "kleiner_weltuntergang"],
            ["wetter_woche", "deep_dive", "realitaets_check", "feierabend_lounge"],
        ]
        monday = datetime(2026, 11, 23, 8, tzinfo=ZONE)
        for day in range(7):
            for index, hour in enumerate((8, 10, 14, 16)):
                target = (monday + timedelta(days=day)).replace(hour=hour).astimezone(timezone.utc)
                self.assertEqual(select_program(target, DEFAULTS["week_plan"], topics)[0], expected[day][index])
        quiz_topics = [
            NewsItem("Kurioser Rekord mit 42 Teilnehmenden", "Ein ungewöhnlicher Wettbewerb.", "Quelle"),
            NewsItem("Skurriler Hund gewinnt", "Ein Hund sorgt mit einem kuriosen Auftritt für Aufsehen.", "Quelle"),
        ]
        noon_formats = [
            "schaetz_duell", "drei_schlagzeilen_luege", "schaetz_duell",
            "drei_schlagzeilen_luege", "schaetz_duell", "drei_schlagzeilen_luege", "schaetz_duell",
        ]
        for day, expected_format in enumerate(noon_formats):
            target = (monday + timedelta(days=day)).replace(hour=12).astimezone(timezone.utc)
            self.assertEqual(
                select_program(target, DEFAULTS["week_plan"], quiz_topics)[0],
                expected_format,
            )

    def test_unsuitable_news_and_weekend_tech_fall_back(self):
        from copy import deepcopy
        plan = deepcopy(DEFAULTS["week_plan"])
        target = datetime(2026, 11, 23, 10, tzinfo=ZONE)
        item = NewsItem("Politik im Parlament", "", "Quelle")
        self.assertEqual(select_program(target, plan, [item])[0], "feierabend_lounge")
        plan["saturday"]["10:00"] = "tech_markt_radar"
        self.assertEqual(select_program(datetime(2026, 11, 28, 10, tzinfo=ZONE), plan, [item])[0], "feierabend_lounge")

    def test_specialist_programs_do_not_depend_on_news_and_other_formats_exclude_markets(self):
        target = datetime(2026, 11, 23, 8, tzinfo=ZONE)
        market = NewsItem("Bitcoin und Aktienkurse steigen", "Börse und DAX.", "Quelle")
        news = NewsItem("Schweizer Gemeinde eröffnet neue Schule", "", "Quelle")
        for hour, expected in ((8, "wetter_woche"), (16, "boersen_update")):
            selected, _, items = select_program(target.replace(hour=hour), DEFAULTS["week_plan"], [market, news])
            self.assertEqual((selected, items), (expected, []))
            self.assertEqual(select_program(target.replace(hour=hour), DEFAULTS["week_plan"], [])[0], expected)
        selected, _, items = select_program(target.replace(hour=14), DEFAULTS["week_plan"], [market, news])
        self.assertEqual(items, [news])
        self.assertEqual(selected, "klugscheisser_60s")

    def test_quiz_slots_require_their_source_material(self):
        number_item = NewsItem("Ein Rekord mit 42 Teilnehmenden", "Der Verein meldet 42 Teilnehmende.", "Quelle")
        target = datetime(2026, 11, 23, 12, tzinfo=ZONE)
        selected, _, items = select_program(target, DEFAULTS["week_plan"], [number_item])
        self.assertEqual(selected, "schaetz_duell")
        self.assertEqual(items, [number_item])

        curious_items = [
            NewsItem("Kurioser Fund", "Ein ungewöhnlicher Gegenstand sorgt für Aufsehen.", "Quelle"),
            NewsItem("Hund stellt Rekord auf", "Der Hund gewinnt einen kuriosen Wettbewerb.", "Quelle"),
        ]
        target = datetime(2026, 11, 24, 12, tzinfo=ZONE)
        selected, _, items = select_program(target, DEFAULTS["week_plan"], curious_items)
        self.assertEqual(selected, "drei_schlagzeilen_luege")
        self.assertEqual(len(items), 2)
        selected, _, _ = select_program(target, DEFAULTS["week_plan"], curious_items[:1])
        self.assertEqual(selected, "feierabend_lounge")

    def test_history_deduplicates_by_title_and_url_only_on_that_swiss_day(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "history.json"
            target = datetime(2026, 11, 23, 8, tzinfo=ZONE)
            first = NewsItem("  Gleiche Meldung! ", "", "Eins", "https://example.test/a")
            duplicate = NewsItem("gleiche meldung", "", "Zwei", "https://example.test/b")
            new = NewsItem("Andere Meldung", "", "Drei", "https://example.test/c")
            self.assertEqual(unseen([first, duplicate, new], target, path), [first, new])
            mark_played([first.__dict__], target, path)
            self.assertEqual(unseen([duplicate, new], target, path), [new])
            self.assertEqual(unseen([duplicate], datetime(2026, 11, 24, 8, tzinfo=ZONE), path), [duplicate])
            path.write_text("[]", encoding="utf-8")
            with self.assertRaises(ValueError):
                unseen([first], target, path)

    def test_weather_maps_codes_and_uses_the_target_day(self):
        dates = [(datetime(2026, 11, 22) + timedelta(days=i)).date().isoformat() for i in range(8)]
        data = {"current": {"time": "2026-11-22T23:00", "temperature_2m": 4, "weather_code": 61},
                "daily": {"time": dates, "weather_code": [0] + [3] * 7,
                          "temperature_2m_min": [0] + [1] * 7, "temperature_2m_max": [0] + [7] * 7},
                "hourly": {"time": ["2026-11-23T18:00"], "weather_code": [2], "temperature_2m": [3]}}
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(data).encode())) as request:
            result = fetch_weather(47.3, 8.5, "Zürich", datetime(2026, 11, 23, 8, tzinfo=ZONE))
        self.assertEqual((result["aktuell"], result["prognose"], result["maximum_grad"]), ("leichter Regen", "bedeckt", 7))
        self.assertEqual((result["abend"], result["abend_grad"]), ("teilweise bewölkt", 3))
        self.assertEqual([day["datum"] for day in result["wochenprognose"]], dates[1:])
        self.assertIn("forecast_days=8", request.call_args.args[0].full_url)
        data["daily"]["temperature_2m_max"][-1] = None
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(data).encode())), self.assertRaises(ValueError):
            fetch_weather(47.3, 8.5, "Zürich", datetime(2026, 11, 23, 8, tzinfo=ZONE))

    def test_quote_uses_preceding_session_close_not_start_of_range(self):
        timestamps = [int(datetime(2026, 11, day, 15, tzinfo=timezone.utc).timestamp()) for day in (18, 19, 20)]
        data = {"chart": {"result": [{"meta": {"regularMarketPrice": 105, "regularMarketTime": timestamps[-1],
                "exchangeTimezoneName": "Europe/Zurich", "currency": "CHF", "chartPreviousClose": 70},
                "timestamp": timestamps, "indicators": {"quote": [{"close": [90, 100, 105]}]}}]}}
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(data).encode())):
            quote = fetch_quote("^SSMI", "SMI")
        self.assertEqual(quote["vorheriger_schluss"], 100)
        self.assertAlmostEqual(quote["veraenderung_prozent"], 5)

    def test_spoken_text_removes_markup_and_converts_numeric_notation(self):
        result = clean("**Wetter:** 14°C, +1.4%, 08:00 Uhr und 42 CHF. 🌤 https://example.org (Quelle: X) (SRF)", ["SRF"])
        self.assertIn("vierzehn Grad", result)
        self.assertIn("plus eins Komma vier Prozent", result)
        self.assertIn("acht Uhr", result)
        self.assertIn("zweiundvierzig Schweizer Franken", result)
        self.assertNotRegex(result, r"[\d*#%°]")
        self.assertNotIn("https", result)
        self.assertNotIn("SRF", result)
        self.assertNotIn("Uhr Uhr", result)

    def test_empty_data_gets_safe_deterministic_fallback_without_llm(self):
        program = DEFAULTS["formats"]["feierabend_lounge"]
        with patch("urllib.request.urlopen", side_effect=AssertionError("LLM must not be called")):
            result = generate_script([], datetime(2026, 11, 23, 16, tzinfo=ZONE),
                                     program=program, host=DEFAULTS["hosts"]["elena"])
        self.assertIn("keine neuen Meldungen", result)
        self.assertTrue(result.endswith(OUTRO))

    def test_dialog_requires_real_speaker_segments_and_preserves_outro(self):
        program = DEFAULTS["formats"]["morgen_kompass"]
        response = io.BytesIO(json.dumps({"message": {"content": "[HOST_A]: Guten Morgen, heute 14°C.\n[HOST_B]: Danke!"}}).encode())
        with patch("urllib.request.urlopen", return_value=response) as request:
            script = generate_script([NewsItem("Nachricht", "", "Quelle")], datetime(2026, 11, 23, 8, tzinfo=ZONE),
                                     program=program, host=DEFAULTS["hosts"]["lukas"],
                                     cohost=DEFAULTS["hosts"]["elena"], dialog=True)
        self.assertIn("[HOST_B]: Danke!", script)
        self.assertIn("vierzehn Grad", script)
        self.assertEqual(script.count("Guten Morgen"), 1)
        self.assertTrue(script.endswith(OUTRO))
        prompt = json.loads(request.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn("200 bis 250 Wörter", prompt)
        self.assertIn("mehrere verständliche Sätze pro Thema", prompt)
        response = io.BytesIO(b'{"message":{"content":"Unmarkierter Text"}}')
        with patch("urllib.request.urlopen", return_value=response), self.assertRaises(LLMError):
            generate_script([NewsItem("Meldung", "", "Quelle")], datetime(2026, 11, 23, 8, tzinfo=ZONE), program=program,
                            host=DEFAULTS["hosts"]["lukas"], cohost=DEFAULTS["hosts"]["elena"], dialog=True)

    def test_short_program_keeps_its_60_second_word_target(self):
        response = io.BytesIO(b'{"message":{"content":"Max: Ein kurzer Beitrag.\\nMax: Noch ein Satz."}}')
        program = {"name": "60 Sekunden Klugscheisser", "tone": "locker", "prompt": "Erkläre ein Thema."}
        with patch("urllib.request.urlopen", return_value=response) as request:
            script = generate_script(
                [NewsItem("Nachricht", "", "Quelle")],
                datetime(2026, 11, 23, 8, tzinfo=ZONE),
                program=program,
                host={"name": "Max", "character": "locker"},
            )
        self.assertNotIn("Max:", script)
        self.assertIn("Ein kurzer Beitrag.", script)
        self.assertIn("Noch ein Satz.", script)
        prompt = json.loads(request.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn("rund 60 Sekunden", prompt)
        self.assertIn("110 bis 130 Wörter", prompt)
        self.assertIn("ohne den Namen des Moderators Max als Präfix", prompt)

    def test_fake_headline_quiz_explicitly_labels_its_single_fictional_option(self):
        response = io.BytesIO(b'{"message":{"content":"Drei Schlagzeilen."}}')
        program = DEFAULTS["formats"]["drei_schlagzeilen_luege"]
        with patch("urllib.request.urlopen", return_value=response) as request:
            generate_script(
                [
                    NewsItem("Kurioser Fund", "Ein ungewöhnlicher Fund.", "Quelle"),
                    NewsItem("Tierischer Rekord", "Ein Hund gewinnt einen Wettbewerb.", "Quelle"),
                ],
                datetime(2026, 11, 24, 12, tzinfo=ZONE),
                program=program,
                host=DEFAULTS["hosts"]["max"],
            )
        prompt = json.loads(request.call_args.args[0].data)["messages"][0]["content"]
        self.assertIn("ungefähr 2 bis 3 Minuten", prompt)
        self.assertIn("260 bis 360 Wörter", prompt)
        self.assertIn("kennzeichne sie bei der Auflösung ausdrücklich als erfunden", prompt)
        self.assertNotIn("erfinde niemals Nachrichten", prompt)


if __name__ == "__main__":
    unittest.main()
