# orchadama

Independent visual and declarative-code orchestration editor.

- Unified AST-driven canvas with independent persisted layout.
- Declarative orchadama DSL with restricted expressions, highlighting, completion and diagnostics.
- Deterministic mock Test Run for sequence, branch, parallel, bounded loop and error traces.
- Read-only import of declarative legacy Agent Markdown and Graph JSON; executable workflows are rejected.
- Independent state, version, CAS persistence, loopback server, CLI and npm package.

No real agents, providers, ACP connections, external tools or schedules are executed.

See [DSL.md](./DSL.md) for the v1 grammar, node catalogue, restricted-expression rules, Test Run semantics and legacy import behavior.

```sh
npm run build:orchadama
node bin/orchadama.js serve
```
