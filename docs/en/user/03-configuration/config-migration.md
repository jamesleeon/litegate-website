# Migrate v1 / Lite site configurations to v2

`litegate config migrate` converts legacy standard sites (`domain:`) and Lite sites to unified v2 (`site:`). It supports local files, Consul KV, LiteMesh KV, and existing KV `_release.json` release snapshots.

This release continues to support legacy formats. First deploy a version that includes this command and supports v2 to every gateway consuming the same KV source. Migrate and verify loading before upgrading to a future version that removes legacy syntax.

## Preview and apply

Run from the gateway's usual working directory. Relative resource paths in the main configuration remain relative to that directory.

```bash
# Preview the active backend from the main configuration
litegate config migrate --config config.yaml

# Validate the entire batch, back up, then write in place
litegate config migrate --config config.yaml --write

# Local directory or a single file
litegate config migrate --config config.yaml --sites ./sites --write
litegate config migrate --config config.yaml --file ./sites/app.lite.yaml --write

# Explicit configured KV backend
litegate config migrate --config config.yaml --source consul --write
litegate config migrate --config config.yaml --source litemesh --write

# One document name relative to the configured site prefix
litegate config migrate --config config.yaml --source consul --key app.yaml --write
```

Preview is the default; `--dry-run` makes it explicit. It prints names, formats and counts without configuration bodies. It cannot be combined with `--write`.

`--source auto` follows runtime backend priority: enabled Consul with `roles.config_watch`, then enabled LiteMesh with that role, otherwise local `sites_dir`. Explicit `file`, `consul` or `litemesh` selects that backend; an explicit KV source can be migrated even before its config watcher is enabled. Connection settings, credentials, namespace and site prefix come from the main configuration. `--sites` and `--file` select the file backend.

Without `--config`, the command uses `LITEGATE_CONFIG` or `config.yaml`. If only the implicit default main file is missing and `--sites` or `--file` is supplied, it uses global defaults. Sites referencing global resources, plugins or credentials should use the real main configuration, plugin binary and runtime environment.

## Scope and validation

- Batch migration covers direct `.yaml` / `.yml` site documents, including multiple YAML documents and Lite multi-domain mappings. Local subdirectories are not scanned. Unsupported nested YAML KV keys cause an error rather than an incomplete success report.
- Existing v2 documents are validated and kept byte-for-byte unchanged. Repeated migration produces no further changes or backups. Local hidden files are skipped by default; dot-prefixed KV site keys remain included, matching KV loading behavior.
- `_shared.yaml` or `_shared.yml` supplies shared definitions and is preserved. Having both is an error.
- Conversion preserves route order, priorities, named services, middleware order, transports and credential references. Lite's implicit HTTPS default becomes explicit `https: true`. Unix socket and FastCGI addresses are preserved.
- When legacy `domain` is omitted or empty, migration uses the actual runtime loading path's fallback: files and KV release snapshots strip `.yaml` / `.yml`, while individual KV documents retain ordinary YAML suffixes (stripping only `.lite` / `.lite.yaml` / `.lite.yml`). For example, individual KV key `kv-nodomain.test.yaml` becomes `site: kv-nodomain.test.yaml`. Explicit domains take precedence.
- Both original and generated configurations pass the common Loader, and their effective settings are compared. Unknown fields, invalid input or non-equivalent conversions fail the batch before writing.
- Unknown-field validation is stricter than legacy KV runtime loading: runtime loading may only warn, while migration refuses to write until those fields are cleaned up.
- Converted YAML is reformatted; comments and anchor syntax survive only in the backup. File/key names stay unchanged. A `site:` marker takes precedence over a historical `.lite.yaml` suffix.
- Output uses the full v2 syntax, explicitly retaining effective settings such as `upstream_type: static` and `https: true`, so it is usually longer than the original Lite shorthand.

The command migrates site syntax only, not the main configuration, Streams, discovery tags or deployment templates. Update upstream sources such as Helm, GitOps or Dashboard release drafts too, so later publication does not revert the migration. Symlinks and ConfigMap mounts are rejected for in-place migration; migrate their source instead.

## Backup and restore

Before writing, the command prints `Backup: <path>/backup.json`. For local migration, the default parent is `.litegate-migrations` beside the sites directory; for KV it is `.litegate-migrations` in the current working directory. Override it with `--backup-dir`. Backups must remain outside the sites directory. They contain original configuration values and should be protected as credential files. New directories/files use `0700`/`0600` on platforms supporting these modes.

```bash
# Preview recovery using the same backend/directory as migration
litegate config restore --config config.yaml --backup /path/to/backup.json

# Restore original bytes
litegate config restore --config config.yaml --backup /path/to/backup.json --write

# Repeat a directory override used during migration
litegate config restore --config config.yaml --sites ./sites --backup /path/to/backup.json --write
```

Restore checks backend identity and document revisions. Documents already matching their original bytes are skipped. Changes made after migration block restoration instead of being overwritten. Restore is repeatable.

An existing KV release snapshot is updated with one CAS operation, retaining Streams and unselected sites; inactive legacy keys remain unchanged. Individual KV keys and local files are written per document, without a batch transaction. A conflict or I/O failure can leave a partially applied batch; the command exits nonzero and identifies its backup. Resolve the conflict, then restore the completed portion from that backup or rerun migration to finish the remaining documents.

Pause other editing/publication during migration. KV writes use CAS. Local writes check content revisions, but cannot provide a cross-process transaction against arbitrary editors. After migration, verify gateway reload status and representative requests. Offline Loader validation does not connect to business upstreams.
