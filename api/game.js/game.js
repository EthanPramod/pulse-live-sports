const leagues = { nba: "basketball/nba", nfl: "football/nfl" };

module.exports = async function gameSummary(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Use GET to load a game box score." });
  }
  const league = String(req.query.league || "").toLowerCase();
  const event = String(req.query.event || "");
  if (!leagues[league] || !/^\d{5,15}$/.test(event)) {
    return res.status(400).json({ error: "A supported league and valid game ID are required." });
  }
  const upstream = `https://site.api.espn.com/apis/site/v2/sports/${leagues[league]}/summary?event=${event}`;
  try {
    const response = await fetch(upstream, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Box score returned ${response.status}`);
    const data = await response.json();
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=10");
    res.setHeader("X-Pulse-Data-Source", "ESPN public box score feed");
    return res.status(200).json(data);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "The player box score provider did not respond." });
  }
};
