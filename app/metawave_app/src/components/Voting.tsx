import React, { useCallback, useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { getVotingBrowserId, Vote, VotingStatistics, votingRequest } from "../voting";
import { votingStyles as styles } from "../styles/votingStyles";

type Ranking = "plays" | "favorites" | "critical" | "artists";
const tabs: { value: Ranking; label: string }[] = [
  { value: "plays", label: "Meistgespielt" }, { value: "favorites", label: "Favoriten" },
  { value: "critical", label: "Kritik" }, { value: "artists", label: "Künstler" },
];

export function useVoting(token: string | null, playId?: string | null) {
  const [browserId, setBrowserId] = useState<string | null>(null);
  const [statistics, setStatistics] = useState<VotingStatistics | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const busyRef = useRef(false);
  const sequence = useRef(0);

  useEffect(() => {
    active.current = true;
    getVotingBrowserId().then(id => { if (active.current) setBrowserId(id); }).catch(reason => {
      console.error("Voting-Browser-ID konnte nicht erstellt werden:", reason);
      if (active.current) setError(reason instanceof Error ? reason.message : "Voting-Browser-ID konnte nicht erstellt werden.");
    });
    return () => { active.current = false; sequence.current++; };
  }, []);

  const refresh = useCallback(async () => {
    if (!token || !browserId) return;
    const request = ++sequence.current;
    try {
      const result = await votingRequest<VotingStatistics>(token, `?browser_id=${encodeURIComponent(browserId)}`);
      if (active.current && request === sequence.current) {
        setStatistics(result);
        setError("");
      }
    } catch (reason) {
      console.error("Voting-Statistiken konnten nicht geladen werden:", reason);
      if (active.current && request === sequence.current) setError(reason instanceof Error ? reason.message : "Statistiken nicht erreichbar.");
    }
  }, [token, browserId]);

  useEffect(() => {
    if (!token || !browserId) return;
    void refresh();
    const timer = setInterval(() => { if (!busyRef.current) void refresh(); }, 20000);
    return () => { clearInterval(timer); sequence.current++; };
  }, [token, browserId, refresh, playId]);

  const change = useCallback(async (route: string, data: object): Promise<boolean> => {
    if (!token || !browserId || busyRef.current) return false;
    busyRef.current = true;
    sequence.current++;
    setBusy(true);
    try {
      await votingRequest(token, route, data);
      await refresh();
      return true;
    } catch (reason) {
      console.error("Voting-Aktion fehlgeschlagen:", reason);
      await refresh();
      if (active.current) setError(reason instanceof Error ? reason.message : "Aktion fehlgeschlagen.");
      return false;
    } finally {
      busyRef.current = false;
      if (active.current) setBusy(false);
    }
  }, [token, browserId, refresh]);

  return {
    statistics, error, busy, refresh,
    vote: (filename: string, currentPlayId: string, value: Vote) =>
      change("/vote", { filename, play_id: currentPlayId, browser_id: browserId, vote: value }),
  };
}

type Voting = ReturnType<typeof useVoting>;

type ArtistRanking = {
  name: string;
  songs: number;
  plays: number;
  upvotes: number;
  downvotes: number;
};

function getArtistRankings(songs: VotingStatistics["songs"]): ArtistRanking[] {
  const artists = new Map<string, ArtistRanking>();
  songs.forEach(song => {
    const name = (song.author || "").trim() || "Unbekannt";
    const key = name.toLocaleLowerCase("de-CH");
    const artist = artists.get(key) || { name, songs: 0, plays: 0, upvotes: 0, downvotes: 0 };
    artist.songs++;
    artist.plays += song.plays;
    artist.upvotes += song.upvotes;
    artist.downvotes += song.downvotes;
    artists.set(key, artist);
  });
  return Array.from(artists.values()).sort((a, b) =>
    b.plays - a.plays || (b.upvotes - b.downvotes) - (a.upvotes - a.downvotes) || a.name.localeCompare(b.name, "de"));
}

export function VoteButtons({ voting, filename, playId, isSpeaker }: { voting: Voting; filename?: string; playId?: string | null; isSpeaker?: boolean }) {
  const song = voting.statistics?.songs.find(item => item.filename === filename);
  const isCurrentPlay = Boolean(song && playId && voting.statistics?.current_play?.id === playId &&
    voting.statistics.current_play.filename === filename);
  const canVote = isCurrentPlay && !voting.busy;
  if (isSpeaker || !filename) return null;
  return (
    <View>
      <View style={styles.voteRow}>
        {([1, -1] as const).map(value => (
          <TouchableOpacity key={value} style={[styles.voteButton, isCurrentPlay && song?.my_vote === value && styles.voteActive]}
            disabled={!canVote} accessibilityRole="button"
            accessibilityLabel={value === 1 ? "Titel positiv bewerten" : "Titel negativ bewerten"}
            accessibilityState={{ selected: isCurrentPlay && song?.my_vote === value, disabled: !canVote }}
            onPress={() => { if (playId && canVote) void voting.vote(filename, playId, song?.my_vote === value ? 0 : value); }}>
            <Ionicons name={value === 1 ? "thumbs-up-outline" : "thumbs-down-outline"} size={16} color="#FFFFFF" />
            <Text style={styles.voteText}>{value === 1 ? song?.upvotes ?? "–" : song?.downvotes ?? "–"}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!!voting.error && <Text style={styles.voteHint}>{voting.error}</Text>}
    </View>
  );
}

export function VotingStatisticsContent({ voting }: { voting: Voting }) {
  const [tab, setTab] = useState<Ranking>("plays");
  const songs = [...(voting.statistics?.songs || [])];
  const totalPlays = songs.reduce((total, song) => total + song.plays, 0);
  const totalUpvotes = songs.reduce((total, song) => total + song.upvotes, 0);
  const totalDownvotes = songs.reduce((total, song) => total + song.downvotes, 0);
  const totalVotes = totalUpvotes + totalDownvotes;
  const approval = totalVotes ? Math.round(totalUpvotes / totalVotes * 100) : null;
  const mostPlayed = [...songs].filter(song => song.plays > 0)
    .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, "de")).slice(0, 5);
  const mostLoved = [...songs].filter(song => song.upvotes + song.downvotes > 0)
    .sort((a, b) => (b.upvotes - b.downvotes) - (a.upvotes - a.downvotes) ||
      b.upvotes - a.upvotes || a.title.localeCompare(b.title, "de")).slice(0, 5);
  const artists = getArtistRankings(songs);
  if (tab === "plays") songs.sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, "de"));
  if (tab === "favorites") songs.sort((a, b) => (b.upvotes - b.downvotes) - (a.upvotes - a.downvotes) ||
    b.upvotes - a.upvotes || (b.upvotes + b.downvotes) - (a.upvotes + a.downvotes) || a.title.localeCompare(b.title, "de"));
  if (tab === "critical") songs.sort((a, b) => b.downvotes - a.downvotes || a.title.localeCompare(b.title, "de"));

  const metrics = [
    { icon: "musical-notes-outline" as const, label: "Aktive Titel", value: voting.statistics?.total_songs ?? "–" },
    { icon: "play-outline" as const, label: "Abspielstarts", value: totalPlays.toLocaleString("de-CH") },
    { icon: "thumbs-up-outline" as const, label: "Positive Stimmen", value: totalUpvotes.toLocaleString("de-CH") },
    { icon: "heart-outline" as const, label: "Zustimmung", value: approval === null ? "–" : `${approval} %` },
  ];

  const renderSongRow = (song: typeof songs[number], index: number) => {
    const netVotes = song.upvotes - song.downvotes;
    const value = tab === "plays" ? song.plays.toLocaleString("de-CH")
      : tab === "critical" ? song.downvotes.toLocaleString("de-CH")
        : `${netVotes > 0 ? "+" : ""}${netVotes}`;
    const label = tab === "plays" ? "Starts" : tab === "critical" ? "Ablehnungen" : "Netto-Stimmen";
    return (
      <View key={song.filename} style={styles.row}>
        <Text style={[styles.rank, index < 3 && styles.rankHighlight]}>{String(index + 1).padStart(2, "0")}</Text>
        <View style={styles.text}>
          <Text style={styles.songTitle} numberOfLines={1}>{song.title}</Text>
          <Text style={styles.detail} numberOfLines={1}>{song.author || "Unbekannt"} · ↑ {song.upvotes} · ↓ {song.downvotes}</Text>
        </View>
        <View style={styles.rowStat}>
          <Text style={styles.rowValue}>{value}</Text>
          <Text style={styles.rowMetric}>{label}</Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.dashboard}>
      <View style={styles.hero}>
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>DEIN MUSIKÜBERBLICK</Text>
          <Text style={styles.title}>Was bei euch beliebt ist</Text>
          <Text style={styles.subtitle}>Meistgespielte Titel, Favoriten und die Stimmen der Hörer auf einen Blick.</Text>
        </View>
        <TouchableOpacity style={styles.refreshButton} onPress={() => void voting.refresh()}
          accessibilityRole="button" accessibilityLabel="Statistiken aktualisieren">
          <Ionicons name="refresh-outline" size={17} color="#E8E1F7" />
          <Text style={styles.refreshText}>Aktualisieren</Text>
        </TouchableOpacity>
      </View>

      {!!voting.error && <Text style={styles.error}>{voting.error}</Text>}
      {!!voting.statistics?.warning && <Text style={styles.error}>{voting.statistics.warning}</Text>}
      {!voting.statistics ? <ActivityIndicator color="#FFFFFF" style={{ margin: 20 }} /> : (
        <>
          <View style={styles.metrics}>
            {metrics.map(metric => (
              <View key={metric.label} style={styles.metricCard}>
                <View style={styles.metricIcon}>
                  <Ionicons name={metric.icon} size={17} color="#C8B7FF" />
                </View>
                <Text style={styles.metricValue}>{metric.value}</Text>
                <Text style={styles.metricLabel}>{metric.label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.chartGrid}>
            <View style={styles.chartCard}>
              <View style={styles.chartHeader}>
                <View style={styles.chartHeading}>
                  <Text style={styles.chartTitle}>Am häufigsten gespielt</Text>
                  <Text style={styles.chartDescription}>Rangliste nach tatsächlichen Liedstarts</Text>
                </View>
                <Ionicons name="bar-chart-outline" size={19} color="#B7A2EF" />
              </View>
              {mostPlayed.length ? mostPlayed.map((song, index) => {
                const maxPlays = mostPlayed[0].plays;
                const width: `${number}%` = maxPlays ? `${song.plays / maxPlays * 100}%` : "0%";
                return (
                  <View key={song.filename} style={styles.chartRow}>
                    <View style={styles.chartMeta}>
                      <Text style={styles.chartRank}>{String(index + 1).padStart(2, "0")}</Text>
                      <View style={styles.chartText}>
                        <Text style={styles.chartSong} numberOfLines={1}>{song.title}</Text>
                        <Text style={styles.chartArtist} numberOfLines={1}>{song.author || "Unbekannt"}</Text>
                      </View>
                      <Text style={styles.chartValue}>{song.plays.toLocaleString("de-CH")}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.playBar, { width }]} />
                    </View>
                  </View>
                );
              }) : <Text style={styles.empty}>{songs.length ? "Noch keine Abspielstarts erfasst." : "Noch keine Titel vorhanden."}</Text>}
            </View>

            <View style={styles.chartCard}>
              <View style={styles.chartHeader}>
                <View style={styles.chartHeading}>
                  <Text style={styles.chartTitle}>Bewertungen im Vergleich</Text>
                  <Text style={styles.chartDescription}>Netto-Stimmen · Grün positiv, Rot negativ</Text>
                </View>
                <Ionicons name="heart-outline" size={19} color="#B7A2EF" />
              </View>
              {mostLoved.length ? mostLoved.map((song, index) => {
                const maxVotes = Math.max(...mostLoved.map(item => item.upvotes + item.downvotes));
                const total = song.upvotes + song.downvotes;
                const width = maxVotes ? total / maxVotes * 100 : 0;
                const positiveWidth = total ? song.upvotes / total * width : 0;
                const negativeWidth = width - positiveWidth;
                const netVotes = song.upvotes - song.downvotes;
                return (
                  <View key={song.filename} style={styles.chartRow}>
                    <View style={styles.chartMeta}>
                      <Text style={styles.chartRank}>{String(index + 1).padStart(2, "0")}</Text>
                      <View style={styles.chartText}>
                        <Text style={styles.chartSong} numberOfLines={1}>{song.title}</Text>
                        <Text style={styles.chartArtist} numberOfLines={1}>↑ {song.upvotes} · ↓ {song.downvotes}</Text>
                      </View>
                      <Text style={[styles.chartValue, netVotes < 0 && styles.negativeValue]}>
                        {netVotes > 0 ? "+" : ""}{netVotes}
                      </Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.voteBarPositive, { width: `${positiveWidth}%` }]} />
                      <View style={[styles.voteBarNegative, { width: `${negativeWidth}%` }]} />
                    </View>
                  </View>
                );
              }) : <Text style={styles.empty}>Noch keine Bewertungen vorhanden.</Text>}
            </View>
          </View>

          <View style={styles.rankingSection}>
            <View style={styles.rankingHeader}>
              <View>
                <Text style={styles.sectionTitle}>Alle Statistiken</Text>
                <Text style={styles.chartDescription}>Sortiere Titel und Künstler nach Interesse.</Text>
              </View>
              <Text style={styles.resultCount}>{tab === "artists" ? artists.length : songs.length} Einträge</Text>
            </View>
            <View style={styles.tabs}>
              {tabs.map(item => (
                <TouchableOpacity key={item.value} style={[styles.tab, tab === item.value && styles.tabActive]}
                  accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: tab === item.value }}
                  onPress={() => setTab(item.value)}>
                  <Text style={[styles.tabText, tab === item.value && styles.tabTextActive]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.list}>
              {tab === "artists" ? (
                artists.length ? artists.map((artist, index) => (
                  <View key={artist.name} style={styles.row}>
                    <Text style={[styles.rank, index < 3 && styles.rankHighlight]}>{String(index + 1).padStart(2, "0")}</Text>
                    <View style={styles.text}>
                      <Text style={styles.songTitle} numberOfLines={1}>{artist.name}</Text>
                      <Text style={styles.detail}>{artist.songs} Titel · ↑ {artist.upvotes} · ↓ {artist.downvotes}</Text>
                    </View>
                    <View style={styles.rowStat}>
                      <Text style={styles.rowValue}>{artist.plays.toLocaleString("de-CH")}</Text>
                      <Text style={styles.rowMetric}>Starts</Text>
                    </View>
                  </View>
                )) : <Text style={styles.empty}>Keine Künstler vorhanden.</Text>
              ) : songs.length ? songs.map(renderSongRow) : <Text style={styles.empty}>Keine Titel vorhanden.</Text>}
            </View>
          </View>
          <Text style={styles.disclaimer}>
            Abspielstarts zählen serverseitige Liedstarts, nicht einzelne Zuhörer. Pro Browser ist eine Stimme je Wiedergabe möglich.
          </Text>
          <Text style={styles.autoRefresh}>Die Statistik wird automatisch alle 20 Sekunden aktualisiert.</Text>
        </>
      )}
    </View>
  );
}
