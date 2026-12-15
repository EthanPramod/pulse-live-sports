const LEAGUES = [
  { id: "nba", name: "NBA", path: "basketball/nba", badge: "NBA" },
  { id: "nfl", name: "NFL", path: "football/nfl", badge: "NFL" },
];
const REFRESH_MS = 30000;
let games = [], activeSport = "all", activeFilter = "all", refreshing = false;
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value || "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const now = () => new Intl.DateTimeFormat(undefined, {hour:"numeric", minute:"2-digit"}).format(new Date());
const today = () => new Intl.DateTimeFormat(undefined, {weekday:"long", month:"long", day:"numeric"}).format(new Date());
function getStatus(event) {
  const c = event.competitions && event.competitions[0] || {};
  return { state: c.status && c.status.type && c.status.type.state || "pre", detail: c.status && c.status.type && c.status.type.shortDetail || "Scheduled", clock: c.status && c.status.displayClock || "", period: c.status && c.status.period || 0 };
}
function teamInfo(team) {
  const t = team.team || {};
  return {name:t.displayName || t.name || "Team", abbr:t.abbreviation || "--", score:team.score == null ? "—" : team.score, record:team.records && team.records[0] && team.records[0].summary || ""};
}
function toGame(event, league) {
  const c = event.competitions && event.competitions[0] || {};
  const teams = c.competitors || [];
  return {league:league.id, leagueName:league.name, badge:league.badge, date:event.date, status:getStatus(event), home:teamInfo(teams.find(x=>x.homeAway==="home") || teams[0] || {}), away:teamInfo(teams.find(x=>x.homeAway==="away") || teams[1] || {}), leaders:c.leaders || []};
}
async function fetchLeague(league) {
  const response = await fetch("https://site.api.espn.com/apis/site/v2/sports/" + league.path + "/scoreboard", {cache:"no-store"});
  if (!response.ok) throw new Error(league.name + " feed unavailable");
  const data = await response.json();
  return (data.events || []).map(event => toGame(event, league));
}
function showError() {
  $("#games-container").innerHTML = "<div class='empty-state'><strong>Couldn’t load the live scoreboard</strong><span>Check your connection and try refreshing.</span></div>";
  $("#live-summary").textContent = "Live feed temporarily unavailable";
}
function leaderChips(game) {
  return (game.leaders || []).slice(0,3).map(category => {
    const item = category.leaders && category.leaders[0];
    if (!item) return "";
    const name = item.athlete && (item.athlete.shortName || item.athlete.displayName) || "Player";
    return "<span class='player-chip'><b>" + esc(name) + "</b> " + esc(category.name || "Stat") + " <span class='stat-value'>" + esc(item.displayValue || item.value || "—") + "</span></span>";
  }).join("");
}
function teamRow(team, state) {
  const record = team.record ? "<div class='team-record'>" + esc(team.record) + "</div>" : "";
  return "<div class='team'><span class='team-logo'>" + esc(team.abbr) + "</span><div><div class='team-name'>" + esc(team.name) + "</div>" + record + "</div><span class='team-score'>" + (state === "pre" ? "—" : esc(team.score)) + "</span></div>";
}
function gameCard(game) {
  const s = game.status, state = s.state;
  const statusClass = state === "in" ? "live" : state === "post" ? "final" : "soon";
  const label = state === "in" ? "LIVE" : state === "post" ? "FINAL" : new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"}).format(new Date(game.date));
  const clock = state === "in" ? (game.league === "nba" ? "Q" + (s.period || "—") + " · " + (s.clock || s.detail) : s.detail) : "";
  const chips = leaderChips(game) || "<span class='player-empty'>" + (state === "pre" ? "Player stats available at tipoff / kickoff" : "Player leaders unavailable for this game") + "</span>";
  return "<article class='game-card'><div class='card-top'><span>" + game.leagueName + " <span style='color:#434c55'>/</span> " + (state === "in" ? "IN PROGRESS" : state === "post" ? "COMPLETED" : "SCHEDULED") + "</span><span class='status " + statusClass + "'>" + esc(label) + "</span></div><div class='game-main'><div class='teams'>" + teamRow(game.away,state) + teamRow(game.home,state) + "</div><div class='game-clock'>" + (state === "post" ? "FINAL" : esc(clock)) + "</div></div><div class='player-row'>" + chips + "</div></article>";
}
function render() {
  const visible = games.filter(game => {
    if (activeSport !== "all" && game.league !== activeSport) return false;
    if (activeFilter === "live") return game.status.state === "in";
    if (activeFilter === "final") return game.status.state === "post";
    if (activeFilter === "upcoming") return game.status.state === "pre";
    return true;
  });
  const live = games.filter(g=>g.status.state === "in").length;
  $("#all-count").textContent = games.length;
  $("#nba-count").textContent = games.filter(g=>g.league === "nba").length;
  $("#nfl-count").textContent = games.filter(g=>g.league === "nfl").length;
  $("#tab-all").textContent = games.length;
  $("#tab-live").textContent = live;
  $("#live-summary").textContent = live ? live + " game" + (live===1?"":"s") + " happening right now" : "No games live right now · " + games.length + " game" + (games.length===1?"":"s") + " on today";
  const groups = LEAGUES.map(league=>({league, entries:visible.filter(g=>g.league===league.id)})).filter(group=>group.entries.length);
  if (!groups.length) {
    const message = games.length ? "No games match this filter right now." : "There are no games scheduled today.";
    $("#games-container").innerHTML = "<div class='empty-state'><strong>Nothing on the board</strong><span>" + message + " Check back later for the latest schedule.</span></div>";
    return;
  }
  $("#games-container").innerHTML = groups.map(group=>"<section class='league-section'><h2 class='league-heading'><span class='league-badge " + group.league.id + "'>" + group.league.badge + "</span> " + group.league.name + " <span class='league-count'>" + group.entries.length + " GAMES</span></h2><div class='games-grid'>" + group.entries.map(gameCard).join("") + "</div></section>").join("");
}
async function loadGames() {
  if (refreshing) return;
  refreshing = true;
  try {
    const results = await Promise.allSettled(LEAGUES.map(fetchLeague));
    const available = results.filter(r=>r.status==="fulfilled");
    if (!available.length) { if (!games.length) showError(); return; }
    games = available.flatMap(r=>r.value).sort((a,b)=>new Date(a.date)-new Date(b.date));
    render();
    $("#updated-at").textContent = now();
  } catch (error) { console.error(error); if (!games.length) showError(); }
  finally { refreshing = false; }
}
document.querySelectorAll("[data-sport]").forEach(button=>button.addEventListener("click",()=>{
  activeSport=button.dataset.sport;
  document.querySelectorAll("[data-sport]").forEach(item=>item.classList.toggle("active",item===button));
  render();
}));
document.querySelectorAll("[data-filter]").forEach(button=>button.addEventListener("click",()=>{
  activeFilter=button.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach(item=>item.classList.toggle("selected",item===button));
  render();
}));
$("#refresh-button").addEventListener("click",loadGames);
$("#today-label").textContent=today().toUpperCase();
$("#intro-date").textContent=today().toUpperCase();
loadGames();
setInterval(loadGames,REFRESH_MS);
