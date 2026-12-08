# Linux hosting and MCP handoff — 2026-12-07

## Owner direction
Run the Linux container/environment. A hosted front end is an option the owner may choose; do not infer a mandate to redesign AutoMind, remove existing capabilities, or introduce a mandatory remote login. Preserve the existing implementations. Autoassembler is a shared engineering resource for AutoMind and ChatGPT. Resonance Network is being pursued as an independent product and does not need to wait for the computer or experimental swarm to mature.

## Verified GitHub state
- Autoassembler main at 211834ffcfa06f8827b98a91d66181309f74f667: official MCP SDK, persistent workspace store, agent credentials, per-workspace locking and revision checks, shared learning and a two-client verification implementation. No files deleted by that commit. This is source inspection, not a completed live test.
- Existing AutoMind × Resonance Network repository: https://github.com/justappgrabbin/automind-resonance-network ; contains Dockerfile and compose.yaml at b0b659b754bce02b54b847674c556bd0ed9ea80f. Do not mistake this for verification of the separate AutoMind mobile computer or a production release.
- Linux repository: https://github.com/justappgrabbin/Linux ; its current package/status must be checked before assuming it is the latest container.

## Hosting options
- Oracle Cloud Always Free: https://www.oracle.com/cloud/free/ — full Linux VM; verify current free allowance, capacity, card requirements, ARM64 compatibility and reclamation terms.
- Google Cloud Free Tier: https://cloud.google.com/free — small Linux VM; confirm region and storage eligibility.
- Northflank: https://northflank.com/pricing — developer sandbox for services and jobs; verify resource and persistent-storage limits.
- Render: https://render.com/free — useful for limited service testing, not a substitute for persistent Linux storage.
- Koyeb: https://www.koyeb.com/pricing — small service hosting; confirm free storage and runtime limitations.
No provider has been selected, provisioned, or authorized to charge money. GitHub source hosting is not a running Linux host.

## Autoassembler deployment checks
1. Preserve current source and existing app workflows. Select a compatible Linux host and verify the actual Node/Bun runtime and dependency installation. Run typecheck/build and existing acceptance checks.
2. Preserve the .automind-data directory on persistent storage (workspaces, agent records, learned solutions); back up before migrations. Verify restore. Configure PORT and APP_URL for the chosen deployment.
3. Configure MCP_ENABLED and a private, strong MCP_ADMIN_TOKEN through the hosting environment; never commit credentials. Keep model configuration optional according to the existing runtime modes.
4. Before public exposure, verify administrator authentication (including studio-session bootstrap), protect all execution routes, and use an actual least-privilege execution boundary for untrusted code. A temporary directory and sanitized process environment are not an OS security sandbox. Current source inspection does not establish full isolation.
5. Use HTTPS and issue independent, scoped credentials for ChatGPT and AutoMind. Do not share the administrator token. The MCP endpoint path is /api/mcp. Confirm client authentication compatibility rather than assuming a bearer-only endpoint works with every client.
6. In Settings > MCP, run "Run Live 2-Client Verification". Record the full report, including failures; verify separate workspace writes, concurrent execution, revision conflicts, revocation, restart recovery, and preservation of existing functions. This suite uses simulated SDK clients; separately verify actual clients.
7. Report the deployed URL, exact commit, actual runtime/build/verification receipts and blockers. Never claim a deployment or integration that has not run.

## Current product and translation priorities
Resonance Network: human self-cultivation, relationships, opportunities and economic independence. The owner has prioritized English translation of https://github.com/mengke-wang/xiaohongshu-ai-workbench and https://github.com/mengke-wang/talent-money-skills for inspection. Translation only: preserve all material, code and functionality; no selective imports, removal, reinterpretation or automatic integration. Translate human-readable Chinese safely without breaking computational symbols, identifiers or syntax. Other supplied repositories remain in translation scope. The owner decides what to incorporate after reviewing the English material.

## Status
This document records decisions and verification tasks only. It does not deploy a server, implement a new container, change application behavior, or claim a completed translation.
