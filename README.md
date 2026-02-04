# vt

## FTL Preview Server

A single-file, zero-dependency Node.js tool for local FTL (FreeMarker Template) rendering with hot-reload preview.

### Features

- 🔍 **File Watching**: Automatically detects FTL file changes
- 🔐 **Basic Auth**: Supports authentication for remote endpoints
- ⚡ **Hot Reload**: Real-time preview updates via Server-Sent Events
- 📜 **Scroll Preservation**: Maintains scroll position across reloads
- 🚫 **Zero Dependencies**: Uses only Node.js built-in modules
- 💡 **Error Display**: Shows rendering errors in the preview

### Quick Start

```bash
# Basic usage
node ftl-preview.js template.ftl

# With Basic Auth
node ftl-preview.js --auth username:password template.ftl

# With custom endpoint and port
node ftl-preview.js --endpoint https://myserver.com/render --port 8080 template.ftl
```

For more information, run:
```bash
node ftl-preview.js --help
```
