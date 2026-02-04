#!/usr/bin/env node

/**
 * FTL Preview Server - 单文件零依赖的 FTL 文件预览工具
 * 
 * 功能特性：
 * 1. 直接返回本地 FTL 文件内容（fake 渲染，不调用远程接口）
 * 2. URL 自动映射到本地文件路径
 * 3. 支持 SSE 热刷新，文件变动时自动重载
 * 4. 保持滚动位置
 * 5. 错误提示
 * 6. 单文件零依赖（仅使用 Node.js 内置模块）
 * 
 * 用法：
 *   node ftl-preview.js [options]
 * 
 * 参数：
 *   -p, --port <port>    服务器端口 (默认: 3000)
 *   -h, --help           显示帮助信息
 * 
 * 示例：
 *   node ftl-preview.js              # 在 3000 端口启动
 *   node ftl-preview.js -p 8080      # 在 8080 端口启动
 * 
 * 访问方式：
 *   http://localhost:3000/tpl/r1.ftl  # 访问项目根目录下的 tpl/r1.ftl 文件
 *   http://localhost:3000/test.ftl    # 访问项目根目录下的 test.ftl 文件
 * 
 * 热刷新：
 *   任意 .ftl 文件变动时，所有打开的页面会自动刷新
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

// 解析命令行参数
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    port: 3000
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      console.log(`
FTL Preview Server - 单文件零依赖的 FTL 文件预览工具

用法：
  node ftl-preview.js [options]

参数：
  -p, --port <port>    服务器端口 (默认: 3000)
  -h, --help           显示帮助信息

示例：
  node ftl-preview.js              # 在 3000 端口启动
  node ftl-preview.js -p 8080      # 在 8080 端口启动

访问方式：
  http://localhost:3000/tpl/r1.ftl  # 访问项目根目录下的 tpl/r1.ftl 文件
  http://localhost:3000/test.ftl    # 访问项目根目录下的 test.ftl 文件
      `);
      process.exit(0);
    } else if (arg === '-p' || arg === '--port') {
      const portValue = args[++i];
      if (!portValue) {
        console.error('错误: -p/--port 参数需要指定端口号');
        process.exit(1);
      }
      const port = parseInt(portValue, 10);
      if (isNaN(port) || port < 1 || port > 65535) {
        console.error('错误: 端口号必须是 1-65535 之间的数字');
        process.exit(1);
      }
      config.port = port;
    }
  }

  return config;
}

// SSE 客户端管理
const sseClients = new Set();

function addSSEClient(res) {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

function notifyClients(event, data) {
  sseClients.forEach(client => {
    try {
      client.write(`event: ${event}\n`);
      client.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch (err) {
      sseClients.delete(client);
    }
  });
}

// 文件监听
const watchedDirs = new Set();
const projectRoot = process.cwd();

function watchDirectory(dir) {
  if (watchedDirs.has(dir)) return;
  
  try {
    if (!fs.existsSync(dir)) return;
    
    watchedDirs.add(dir);
    // Note: recursive option may not work on all platforms (especially Linux)
    // For production use, consider manual recursive directory traversal
    fs.watch(dir, { recursive: true }, (eventType, filename) => {
      if (filename && filename.endsWith('.ftl')) {
        console.log(`[${new Date().toLocaleTimeString()}] 文件变动: ${filename}`);
        notifyClients('reload', { file: filename });
      }
    });
  } catch (err) {
    console.error(`监听目录失败: ${dir}`, err.message);
  }
}

// 初始化监听项目根目录
watchDirectory(projectRoot);

// 客户端注入的脚本
function getClientScript() {
  return `
<script>
(function() {
  // 保存滚动位置
  let scrollPos = { x: 0, y: 0 };
  
  function saveScrollPosition() {
    scrollPos.x = window.scrollX || window.pageXOffset;
    scrollPos.y = window.scrollY || window.pageYOffset;
    sessionStorage.setItem('scrollPos', JSON.stringify(scrollPos));
  }
  
  function restoreScrollPosition() {
    try {
      const saved = sessionStorage.getItem('scrollPos');
      if (saved) {
        scrollPos = JSON.parse(saved);
        window.scrollTo(scrollPos.x, scrollPos.y);
      }
    } catch (e) {}
  }
  
  // 页面加载时恢复滚动位置
  window.addEventListener('load', restoreScrollPosition);
  
  // 定期保存滚动位置
  let scrollTimer;
  window.addEventListener('scroll', function() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(saveScrollPosition, 100);
  });
  
  // SSE 连接
  let eventSource;
  let reconnectTimer;
  
  function connect() {
    eventSource = new EventSource('/_events');
    
    eventSource.addEventListener('reload', function(e) {
      console.log('[FTL Preview] 检测到文件变动，正在刷新...');
      saveScrollPosition();
      window.location.reload();
    });
    
    eventSource.addEventListener('error', function(e) {
      console.log('[FTL Preview] 连接断开，2秒后重连...');
      eventSource.close();
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 2000);
    });
    
    eventSource.addEventListener('open', function(e) {
      console.log('[FTL Preview] 已连接到热刷新服务');
    });
  }
  
  connect();
  
  // 显示提示信息
  const banner = document.createElement('div');
  banner.style.cssText = [
    'position: fixed',
    'bottom: 10px',
    'right: 10px',
    'background: rgba(0,0,0,0.8)',
    'color: #fff',
    'padding: 8px 12px',
    'border-radius: 4px',
    'font-size: 12px',
    'z-index: 9999',
    'font-family: monospace'
  ].join('; ') + ';';
  banner.textContent = 'FTL Preview - 热刷新已启用';
  document.body.appendChild(banner);
  setTimeout(() => banner.style.opacity = '0.3', 2000);
  banner.addEventListener('mouseenter', () => banner.style.opacity = '1');
  banner.addEventListener('mouseleave', () => banner.style.opacity = '0.3');
})();
</script>
`;
}

// 处理 HTTP 请求
function handleRequest(req, res) {
  const url = req.url;
  
  // SSE 事件流
  if (url === '/_events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    
    res.write(': connected\n\n');
    addSSEClient(res);
    
    // 保持连接
    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch (err) {
        clearInterval(keepAlive);
      }
    }, 30000);
    
    req.on('close', () => {
      clearInterval(keepAlive);
    });
    
    return;
  }
  
  // 处理 FTL 文件请求
  if (url.endsWith('.ftl')) {
    // 去掉开头的斜杠，映射到本地文件
    const filePath = path.join(projectRoot, url.slice(1));
    
    // 确保监听文件所在目录
    const fileDir = path.dirname(filePath);
    watchDirectory(fileDir);
    
    fs.readFile(filePath, 'utf8', (err, content) => {
      if (err) {
        const errorPage = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>错误 - FTL Preview</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 800px;
      margin: 50px auto;
      padding: 20px;
      background: #f5f5f5;
    }
    .error {
      background: #fff;
      border-left: 4px solid #e74c3c;
      padding: 20px;
      border-radius: 4px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    h1 {
      color: #e74c3c;
      margin-top: 0;
    }
    code {
      background: #f8f8f8;
      padding: 2px 6px;
      border-radius: 3px;
      font-family: monospace;
    }
    .path {
      color: #666;
      font-size: 14px;
      margin-top: 10px;
    }
  </style>
</head>
<body>
  <div class="error">
    <h1>⚠️ 文件未找到</h1>
    <p>无法读取文件: <code>${filePath}</code></p>
    <p class="path">请求路径: ${url}</p>
    <p class="path">项目根目录: ${projectRoot}</p>
    ${err.code === 'ENOENT' ? '<p>文件不存在，请检查路径是否正确。</p>' : `<p>错误: ${err.message}</p>`}
  </div>
  ${getClientScript()}
</body>
</html>
        `;
        
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(errorPage);
        return;
      }
      
      // 返回 FTL 内容，并注入客户端脚本
      const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${path.basename(filePath)} - FTL Preview</title>
  <style>
    body {
      margin: 0;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.6;
    }
    .ftl-content {
      white-space: pre-wrap;
      font-family: 'Courier New', monospace;
      background: #f8f8f8;
      padding: 20px;
      border-radius: 4px;
      border: 1px solid #ddd;
    }
    .header {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 15px 20px;
      margin: -20px -20px 20px -20px;
      border-radius: 4px 4px 0 0;
    }
    .header h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 500;
    }
    .file-path {
      opacity: 0.9;
      font-size: 12px;
      margin-top: 5px;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>📄 ${path.basename(filePath)}</h1>
    <div class="file-path">${filePath}</div>
  </div>
  <div class="ftl-content">${escapeHtml(content)}</div>
  ${getClientScript()}
</body>
</html>
      `;
      
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      
      console.log(`[${new Date().toLocaleTimeString()}] 已返回: ${url} -> ${filePath}`);
    });
    
    return;
  }
  
  // 默认首页
  const indexPage = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>FTL Preview Server</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 900px;
      margin: 50px auto;
      padding: 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
    }
    .container {
      background: white;
      padding: 40px;
      border-radius: 8px;
      box-shadow: 0 10px 40px rgba(0,0,0,0.2);
    }
    h1 {
      color: #333;
      border-bottom: 3px solid #667eea;
      padding-bottom: 15px;
    }
    .info {
      background: #f8f9fa;
      padding: 20px;
      border-radius: 6px;
      margin: 20px 0;
      border-left: 4px solid #667eea;
    }
    code {
      background: #f1f3f5;
      padding: 3px 8px;
      border-radius: 3px;
      font-family: 'Courier New', monospace;
      color: #e83e8c;
    }
    .example {
      background: #fff;
      border: 1px solid #dee2e6;
      padding: 15px;
      border-radius: 4px;
      margin: 10px 0;
    }
    .example strong {
      color: #667eea;
    }
    ul {
      line-height: 2;
    }
    .footer {
      margin-top: 30px;
      padding-top: 20px;
      border-top: 1px solid #dee2e6;
      color: #6c757d;
      font-size: 14px;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>🚀 FTL Preview Server</h1>
    
    <div class="info">
      <p><strong>服务器已启动！</strong></p>
      <p>项目根目录: <code>${projectRoot}</code></p>
      <p>监听端口: <code>${config.port}</code></p>
    </div>
    
    <h2>📖 使用说明</h2>
    <p>直接在 URL 中输入 FTL 文件路径即可预览，路径相对于项目根目录。</p>
    
    <div class="example">
      <strong>示例 1:</strong> 访问 <code>http://localhost:${config.port}/tpl/r1.ftl</code><br>
      将读取并显示 <code>${projectRoot}/tpl/r1.ftl</code> 文件
    </div>
    
    <div class="example">
      <strong>示例 2:</strong> 访问 <code>http://localhost:${config.port}/test.ftl</code><br>
      将读取并显示 <code>${projectRoot}/test.ftl</code> 文件
    </div>
    
    <h2>✨ 功能特性</h2>
    <ul>
      <li>📂 自动映射 URL 到本地文件路径</li>
      <li>🔄 热刷新：FTL 文件变动时自动重载页面</li>
      <li>📍 保持滚动位置</li>
      <li>❌ 友好的错误提示</li>
      <li>⚡ 单文件零依赖</li>
    </ul>
    
    <div class="footer">
      FTL Preview Server - 简单高效的 FTL 文件预览工具
    </div>
  </div>
  ${getClientScript()}
</body>
</html>
  `;
  
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(indexPage);
}

// HTML 转义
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

// 启动服务器
const config = parseArgs();

const server = http.createServer(handleRequest);

server.listen(config.port, () => {
  console.log('');
  console.log('═══════════════════════════════════════════════════');
  console.log('  🚀 FTL Preview Server 已启动');
  console.log('═══════════════════════════════════════════════════');
  console.log('');
  console.log(`  📂 项目根目录: ${projectRoot}`);
  console.log(`  🌐 访问地址:   http://localhost:${config.port}`);
  console.log(`  🔄 热刷新:     已启用`);
  console.log('');
  console.log('  示例访问:');
  console.log(`    http://localhost:${config.port}/tpl/r1.ftl`);
  console.log(`    http://localhost:${config.port}/test.ftl`);
  console.log('');
  console.log('  按 Ctrl+C 停止服务器');
  console.log('═══════════════════════════════════════════════════');
  console.log('');
});

// 优雅退出
process.on('SIGINT', () => {
  console.log('\n\n正在关闭服务器...');
  server.close(() => {
    console.log('服务器已关闭');
    process.exit(0);
  });
});
