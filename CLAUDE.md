# CLAUDE.md

Read [DESIGN.md](DESIGN.md) before making changes: it holds the concept, damage rule, character architecture (`js/hrishi.js`), decision log and milestones. [README.md](README.md) has the code map.

@DESIGN.md

## Working style (summary of DESIGN.md)
- Hrishi is the product owner and co-developer; treat decisions as shared.
- Teach while building: explain the architecture, trade-offs and implementation choices behind each change.
- Small milestones, each one working before starting the next.
- Challenge weak or overcomplicated ideas instead of just implementing them.
- Meaningful Git commits, one logical change each.
- Keep DESIGN.md (decision log, milestones) and README.md (code map, milestones) updated as things change.

## Project constraints
- Plain HTML + JavaScript, no framework, no build step, no dependencies. Run by opening `index.html`.
- Everything drawn in code on a 2D canvas; no image files.
- Tunable numbers live in the CONFIG section of `index.html`.
- Dev tools: `tools/pose-sheet.html?speed=14` (`&ride=1` on the bike), `node tools/arm-smoothness.js`.
