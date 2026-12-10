# V64 Tamed integration

Optional additive headless adapter; existing solver remains unchanged. Load the intact trusted V64 archive extracted to a local directory. Source archive: https://drive.google.com/file/d/16ZQInFrbTq-m82aMPG9TfkxqjJJ6Xezu/view (10,532,837 bytes). Unified is preserved separately. No LLM required.

Run on Node 24: `node swarmLearning.test.mjs /absolute/path/to/synthia`.

The adapter first runs Auto Assembler, then invokes V64's existing software host and morphogenesis for a missing module using a caller-supplied trusted typed requirement, operations and examples. Generated code goes back through Auto Assembler verification. This is an opt-in programmatic interface, not an automatic UI integration or unrestricted inference engine. The existing V64 host evaluates JavaScript in process; never supply untrusted host code. Session learning is currently in memory; restart persistence not implemented here.

Local test Dec 10: both baseline attempts failed; both generated modules verified. First discovery 1,616 attempts; second recalled formation in 1 attempt. V64 native tests: learners 6/6, software 15/15. No GitHub CI or APK verified.
