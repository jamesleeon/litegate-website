# Build from source

Prepare Go, Git, and GNU Make with the [build environment setup guide](build-environment.md). The repository's `go.mod` determines the required Go version, currently 1.27.1.

## Get the source

```bash
git clone https://github.com/jamesleeon/LiteGate.git
cd LiteGate
go mod download
```

## Common Make commands

Run all commands from the repository root. Outputs default to `cmd/bin/`; platform targets build both LiteGate and CredKeeper.

| Command | Purpose |
| --- | --- |
| `make / make all` | All platforms, plus the Linux amd64 whoami benchmark backend |
| `make windows` | Windows amd64 |
| `make linux` | Linux amd64 |
| `make arm` | Linux arm64 |
| `make mac` | macOS amd64 + arm64 |
| `make credkeeper` | Only CredKeeper for the current Go target |
| `make whoami` | Linux amd64 whoami |
| `make assets` | Refresh stale embedded gzip assets |
| `make reset_env` | Clear persisted GOOS / GOARCH |
| `make clean` | Reset target settings and remove outputs in cmd/bin/ |

For example, build Linux binaries and restore the host target:

```bash
make linux
make reset_env
```

`make` / `make all` resets target settings after successful completion. Individual platform targets persist GOOS / GOARCH with `go env -w`; run `make reset_env` after an individual build or an interrupted build. This clears previous custom values too; record and restore them yourself if needed. `whoami` also sets and clears CGO_ENABLED.

The current Makefile shares these Go environment settings. Run builds sequentially; do not use `make -j` or launch different platform builds concurrently.

Output names include `litegate_linux_amd64`, `credkeeper_linux_amd64`, `litegate_linux_arm64`, and `litegate_darwin_arm64`. Windows produces both `litegate_windows_amd64.exe` and `litegate.exe`, plus corresponding CredKeeper files. Override the output directory and version with `make linux OUT_DIR=dist VERSION=v1.2.3`; the default version comes from `git describe --tags --always`.

## Optional builds

Image filtering is included by default. Use `IMAGE_FILTER=0` or the Go build tag `noimagefilter` to omit it. For site configuration, see [Enable image thumbnails](../04-actions/image-filter.md).

HTTP/3, NATS, Kubernetes and JavaScript plugins are included by default. Omit them independently with `HTTP3=0`, `NATS=0`, `K8S=0` and `JS=0`, or combine the switches:

```bash
make linux HTTP3=0 NATS=0 K8S=0
make windows HTTP3=0 K8S=0
make linux JS=0
go build -tags 'nohttp3,nonats,nok8s' -o litegate ./cmd/litegate
```

`JS=0` omits Ekuma and the JavaScript plugin adapters. For direct builds,
use `go build -tags nojs ./cmd/litegate`. The standard Docker build accepts
`--build-arg BUILD_TAGS=nojs`. This build rejects JavaScript plugin
configuration and `litegate plugins validate-js`. Go plugins remain available.

These switches compose with `BUILD_TAGS` and `H2PATCH=1`. Without HTTP/3, HTTP/1.1 and HTTP/2 remain available; the server does not bind H3 UDP sockets or advertise H3 availability. A `nok8s` build rejects enabled Kubernetes catalogs and `providers.k8s` at startup or main configuration reload. Without NATS, its plugin actions and notification transport are not registered. Rebuild without the switches (or set them to `1`) to restore these features.

- `make linux H2PATCH=1`: include the HTTP/2 write-coalescing patch. It sends response HEADERS together with the first DATA chunk and enlarges the connection write buffer so each full 16 KiB DATA frame becomes one TLS record instead of two; a 64 KiB response then takes about 6 socket writes instead of 10. LiteGate filenames gain `_h2patch` and versions gain `+h2patch`. Default builds use the official standard library. The patch validates the toolchain version and the hashes of the patched source files; the current pinned list contains Go 1.27.3 and rejects mismatches.
- `make h2patch-overlay`: generate only the patch overlay. `make h2patch-test`: test the patch and standard-library HTTP/2 / HTTP code, with `-race` by default; this requires a host toolchain supporting race detection and a C compiler.
- `make test-backlog`: run the Windows backlog regression test on Windows only.

ACME is implemented by the built-in native engine (`pkg/acme`) in every build; no build tag is needed. The lego engine has been removed, and `-tags lego` no longer has any effect.

## Build without Make

First ensure Go targets the host (run `go env -u GOOS GOARCH` if needed). Build the entire package rather than only `main.go`, which omits plugin registration in other files:

```bash
go build -o litegate ./cmd/litegate
```

On Windows, enable the listener backlog adjustment with these flags (`make windows` adds them automatically):

```powershell
go build -tags winbacklog -ldflags="-checklinkname=0" -o litegate.exe ./cmd/litegate
```

Direct builds do not refresh assets automatically. After changing embedded assets, run `make assets` or the corresponding package's `go generate`. For custom plugins, see [build and CLI](../12-plugins/build-and-cli.md).

## Docker and tests

```bash
docker build -t litegate:latest .
go test ./...
```

The Dockerfile uses a multi-stage build with an Alpine runtime image containing CA certificates and timezone data. Tests can also run per package, such as `go test ./internal/router/...`.
