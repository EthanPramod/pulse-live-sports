const leagues = { nba: "basketball/nba", nfl: "football/nfl" };

module.exports = async function scoreboard(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Use GET to load the scoreboard." });
  }
  const league = String(req.query.league || "").toLowerCase();
  const date = String(req.query.date || "");
  if (!leagues[league] || !/^\d{8}$/.test(date)) {
    return res.status(400).json({ error: "A supported league and YYYYMMDD date are required." });
  }
  const upstream = `https://site.api.espn.com/apis/site/v2/sports/${leagues[league]}/scoreboard?dates=${date}`;
  try {
    const response = await fetch(upstream, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Score feed returned ${response.status}`);
    const data = await response.json();
    res.setHeader("Cache-Control", "public, s-maxage=20, stale-while-revalidate=20");
    res.setHeader("X-Pulse-Data-Source", "ESPN public score feed");
    return res.status(200).json(data);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "The score provider did not respond." });
  }
};
