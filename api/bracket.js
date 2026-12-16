// Villains Fantasy live playoff bracket (Vercel serverless function).
// GET /api/bracket → Sleeper's winners bracket, each team's seed, and every team's points
// in the playoff weeks that have started. Cached at the edge for 30 seconds.
const LEAGUE = "1388171060305743872";
const S = "https://api.sleeper.app/v1/";

async function get(path) {
  const r = await fetch(S + path, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error("sleeper " + r.status + " " + path);
  return r.json();
}

module.exports = async (req, res) => {
  try {
    const [league, state, rosters, wb] = await Promise.all([
      get("league/" + LEAGUE), get("state/nfl"), get("league/" + LEAGUE + "/rosters"), get("league/" + LEAGUE + "/winners_bracket"),
    ]);
    const start = Number(league.settings.playoff_week_start) || 15;
    const leg = Number(state.leg || state.week) || 0;
    // Seeds follow the regular-season standings: wins, then points for.
    const order = rosters.map((r) => ({
      rid: r.roster_id,
      w: r.settings.wins || 0,
      l: r.settings.losses || 0,
      pf: (r.settings.fpts || 0) + (r.settings.fpts_decimal || 0) / 100,
    })).sort((a, b) => b.w - a.w || b.pf - a.pf);
    const seeds = {};
    order.forEach((t, i) => { seeds[t.rid] = { seed: i + 1, w: t.w, l: t.l, pf: Math.round(t.pf * 100) / 100 }; });

    const rounds = Math.max(...wb.map((m) => m.r));
    const weeks = {};
    for (let r = 1; r <= rounds; r++) {
      const wk = start + r - 1;
      if (wk > leg || league.status === "pre_draft") continue;
      const rows = await get("league/" + LEAGUE + "/matchups/" + wk);
      const pts = {};
      for (const m of rows || []) pts[m.roster_id] = Math.round((m.points || 0) * 100) / 100;
      weeks[wk] = pts;
    }
    const bracket = wb.map((m) => ({ r: m.r, m: m.m, p: m.p || null, t1: m.t1 || null, t2: m.t2 || null, w: m.w || null, l: m.l || null, t1_from: m.t1_from || null, t2_from: m.t2_from || null }));
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=30");
    return res.status(200).json({ at: new Date().toISOString(), season: league.season, start, leg, rounds, seeds, bracket, weeks });
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Sleeper is not answering right now." });
  }
};
