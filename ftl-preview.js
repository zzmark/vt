#!/usr/bin/env node

/**
 * FTL Preview Server - Zero-dependency local FTL rendering & hot-reload preview tool
 * 
 * DESCRIPTION:
 *   A single-file Node.js script that monitors local FTL (FreeMarker Template) files,
 *   automatically POSTs them to a remote rendering endpoint, and provides hot-reload
 *   preview with scroll position preservation via Server-Sent Events (SSE).
 * 
 * FEATURES:
 *   - File watching: Monitors FTL files for changes and auto-reloads
 *   - Basic Authentication: Supports --auth flag or AUTH environment variable
 *   - SSE hot-reload: Real-time preview updates without manual refresh
 *   - Scroll preservation: Maintains scroll position across reloads
 *   - Error display: Shows rendering errors in the preview
 *   - Zero dependencies: Uses only Node.js built-in modules
 * 
 * USAGE:
 *   node ftl-preview.js [options] <ftl-file>
 * 
 * ARGUMENTS:
 *   ftl-file          Path to the FTL file to preview (required)
 * 
 * OPTIONS:
 *   --port <port>     Local server port (default: 3000)
 *   --endpoint <url>  Remote rendering endpoint (default: https://example.com/post)
 *   --auth <creds>    Basic auth credentials in format "username:password"
 *   --help            Show this help message
 * 
 * ENVIRONMENT VARIABLES:
 *   AUTH              Basic auth credentials (format: "username:password")
 *                     Command line --auth takes precedence over this
 * 
 * EXAMPLES:
 *   # Basic usage
 *   node ftl-preview.js template.ftl
 * 
 *   # With custom port
 *   node ftl-preview.js --port 8080 template.ftl
 * 
 *   # With Basic Auth from command line
 *   node ftl-preview.js --auth user:pass template.ftl
 * 
 *   # With Basic Auth from environment
 *   AUTH=user:pass node ftl-preview.js template.ftl
 * 
 *   # With custom endpoint
 *   node ftl-preview.js --endpoint https://myserver.com/render template.ftl
 * 
 * HOW IT WORKS:
 *   1. Watches the specified FTL file for changes
 *   2. On change, reads the file and POSTs to the rendering endpoint
 *   3. Serves the rendered HTML with SSE injection for hot-reload
 *   4. Preserves scroll position using localStorage
 *   5. Displays any rendering errors in the preview
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    port: 3000,
    endpoint: 'https://example.com/post',
    auth: process.env.AUTH || '',
    ftlFile: '',
    showHelp: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '--help' || arg === '-h') {
      config.showHelp = true;
      return config;
    }
    
    if (arg === '--port' && i + 1 < args.length) {
      config.port = parseInt(args[++i], 10);
      continue;
    }
    
    if (arg === '--endpoint' && i + 1 < args.length) {
      config.endpoint = args[++i];
      continue;
    }
    
    if (arg === '--auth' && i + 1 < args.length) {
      config.auth = args[++i];
      continue;
    }
    
    // Treat as FTL file if it doesn't start with --
    if (!arg.startsWith('--') && !config.ftlFile) {
      config.ftlFile = arg;
    }
  }

  return config;
}

// Show help message
function showHelp() {
  const helpText = `
FTL Preview Server - Zero-dependency local FTL rendering & hot-reload preview tool

USAGE:
  node ftl-preview.js [options] <ftl-file>

ARGUMENTS:
  ftl-file          Path to the FTL file to preview (required)

OPTIONS:
  --port <port>     Local server port (default: 3000)
  --endpoint <url>  Remote rendering endpoint (default: https://example.com/post)
  --auth <creds>    Basic auth credentials in format "username:password"
  --help            Show this help message

ENVIRONMENT VARIABLES:
  AUTH              Basic auth credentials (format: "username:password")
                    Command line --auth takes precedence over this

EXAMPLES:
  # Basic usage
  node ftl-preview.js template.ftl

  # With custom port
  node ftl-preview.js --port 8080 template.ftl

  # With Basic Auth from command line
  node ftl-preview.js --auth user:pass template.ftl

  # With Basic Auth from environment
  AUTH=user:pass node ftl-preview.js template.ftl

  # With custom endpoint
  node ftl-preview.js --endpoint https://myserver.com/render template.ftl
`;
  console.log(helpText);
}

// Make HTTP/HTTPS POST request
function makeRequest(url, data, auth) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const isHttps = parsedUrl.protocol === 'https:';
    const client = isHttps ? https : http;
    
    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (isHttps ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'Content-Length': Buffer.byteLength(data)
      }
    };
    
    // Add Basic Auth header if credentials provided
    if (auth) {
      const authBuffer = Buffer.from(auth).toString('base64');
      options.headers['Authorization'] = `Basic ${authBuffer}`;
    }
    
    const req = client.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body);
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${body}`));
        }
      });
    });
    
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

// Global state
let cachedContent = '';
let lastError = null;
const sseClients = [];

// Render FTL file
async function renderFtl(ftlPath, endpoint, auth) {
  try {
    const content = fs.readFileSync(ftlPath, 'utf8');
    const rendered = await makeRequest(endpoint, content, auth);
    cachedContent = rendered;
    lastError = null;
    notifyClients();
    console.log(`[${new Date().toISOString()}] Rendered successfully`);
  } catch (error) {
    lastError = error.message;
    console.error(`[${new Date().toISOString()}] Render error:`, error.message);
    notifyClients();
  }
}

// Notify SSE clients
function notifyClients() {
  // Iterate backwards to safely remove disconnected clients
  for (let i = sseClients.length - 1; i >= 0; i--) {
    try {
      sseClients[i].write(`data: reload\n\n`);
    } catch (error) {
      // Client disconnected, remove from array
      sseClients.splice(i, 1);
    }
  }
}

// Watch file for changes
function watchFile(ftlPath, endpoint, auth) {
  let debounceTimer = null;
  
  fs.watch(ftlPath, (eventType) => {
    if (eventType === 'change') {
      // Debounce file changes
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        console.log(`[${new Date().toISOString()}] File changed, re-rendering...`);
        renderFtl(ftlPath, endpoint, auth);
      }, 100);
    }
  });
  
  console.log(`Watching ${ftlPath} for changes...`);
}

// Create HTML wrapper with SSE and scroll preservation
function createHtmlWrapper(content, error) {
  if (error) {
    content = `
      <div style="background: #fee; border: 2px solid #f00; padding: 20px; margin: 20px; border-radius: 5px;">
        <h2 style="color: #f00; margin-top: 0;">Rendering Error</h2>
        <pre style="white-space: pre-wrap; word-wrap: break-word;">${escapeHtml(error)}</pre>
      </div>
    `;
  }
  
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>FTL Preview</title>
  <style>
    body { margin: 0; padding: 0; }
  </style>
</head>
<body>
${content}
<script>
  // Save scroll position before reload
  function saveScrollPosition() {
    localStorage.setItem('ftl-preview-scroll-y', window.scrollY.toString());
    localStorage.setItem('ftl-preview-scroll-x', window.scrollX.toString());
  }
  
  // Restore scroll position after reload
  function restoreScrollPosition() {
    const scrollY = localStorage.getItem('ftl-preview-scroll-y');
    const scrollX = localStorage.getItem('ftl-preview-scroll-x');
    if (scrollY != null && scrollX != null) {
      window.scrollTo(parseInt(scrollX, 10), parseInt(scrollY, 10));
    }
  }
  
  // Setup SSE connection for hot reload
  const eventSource = new EventSource('/sse');
  eventSource.onmessage = function(event) {
    if (event.data === 'reload') {
      saveScrollPosition();
      location.reload();
    }
  };
  
  eventSource.onerror = function() {
    console.log('SSE connection lost, will retry...');
  };
  
  // Restore scroll position on load
  window.addEventListener('load', restoreScrollPosition);
  
  // Save scroll position periodically
  let scrollTimer = null;
  window.addEventListener('scroll', function() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(saveScrollPosition, 100);
  });
</script>
</body>
</html>`;
}

// Escape HTML special characters
function escapeHtml(text) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

// Create HTTP server
function createServer(port) {
  const server = http.createServer((req, res) => {
    // SSE endpoint
    if (req.url === '/sse') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });
      
      sseClients.push(res);
      
      // Send initial connection message
      res.write(': connected\n\n');
      
      // Remove client on disconnect
      req.on('close', () => {
        const index = sseClients.indexOf(res);
        if (index !== -1) {
          sseClients.splice(index, 1);
        }
      });
      
      return;
    }
    
    // Main preview page
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      const html = createHtmlWrapper(cachedContent, lastError);
      res.end(html);
      return;
    }
    
    // 404 for other routes
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  });
  
  server.listen(port, () => {
    console.log(`\n✓ FTL Preview Server started`);
    console.log(`  URL: http://localhost:${port}`);
    console.log(`  Press Ctrl+C to stop\n`);
  });
  
  return server;
}

// Main function
async function main() {
  const config = parseArgs();
  
  if (config.showHelp) {
    showHelp();
    process.exit(0);
  }
  
  // Validate FTL file
  if (!config.ftlFile) {
    console.error('Error: FTL file path is required\n');
    showHelp();
    process.exit(1);
  }
  
  const ftlPath = path.resolve(config.ftlFile);
  
  if (!fs.existsSync(ftlPath)) {
    console.error(`Error: File not found: ${ftlPath}`);
    process.exit(1);
  }
  
  // Validate port
  if (isNaN(config.port) || config.port < 1 || config.port > 65535) {
    console.error('Error: Invalid port number');
    process.exit(1);
  }
  
  console.log('FTL Preview Server');
  console.log('==================');
  console.log(`File:     ${ftlPath}`);
  console.log(`Endpoint: ${config.endpoint}`);
  console.log(`Auth:     ${config.auth ? '***' : 'None'}`);
  console.log(`Port:     ${config.port}`);
  console.log('');
  
  // Initial render
  console.log('Performing initial render...');
  await renderFtl(ftlPath, config.endpoint, config.auth);
  
  // Start watching file
  watchFile(ftlPath, config.endpoint, config.auth);
  
  // Start server
  createServer(config.port);
}

// Run main function
if (require.main === module) {
  main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { parseArgs, makeRequest, createHtmlWrapper, escapeHtml };
