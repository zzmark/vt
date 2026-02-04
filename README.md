# vt

## FTL Preview Server

单文件零依赖的 FTL 文件预览工具，支持实时热刷新。

### 功能特性

- 📂 **URL 映射**: 自动将 URL 映射到本地文件路径
- 🔄 **热刷新**: FTL 文件变动时自动重载页面
- 📍 **滚动保持**: 刷新后保持原有滚动位置
- ❌ **错误提示**: 友好的错误页面和提示信息
- ⚡ **零依赖**: 仅使用 Node.js 内置模块
- 🎯 **直接渲染**: 直接返回文件内容，无需远程 API

### 快速开始

```bash
# 使用默认端口 3000 启动
node ftl-preview.js

# 指定端口启动
node ftl-preview.js -p 8080

# 查看帮助
node ftl-preview.js --help
```

### 使用方式

启动服务器后，在浏览器中访问 FTL 文件：

```
http://localhost:3000/tpl/r1.ftl  → 读取项目根目录下的 tpl/r1.ftl
http://localhost:3000/test.ftl    → 读取项目根目录下的 test.ftl
```

URL 路径自动映射到项目根目录的相对路径。

### 命令行参数

- `-p, --port <port>` - 指定服务器端口（默认: 3000）
- `-h, --help` - 显示帮助信息

### 技术实现

- **HTTP 服务器**: 使用 Node.js 原生 `http` 模块
- **文件监听**: 使用 `fs.watch` 监听文件变动
- **SSE 推送**: 通过 Server-Sent Events 实现热刷新
- **SSE 端点**: `/_events`（带下划线前缀的功能性接口）

### 特性说明

#### 1. 直接文件服务（Fake 渲染）

不调用远程渲染接口，直接返回本地 FTL 文件内容。文件内容会被 HTML 转义后显示在页面中。

#### 2. 热刷新

- 自动监听项目目录下的所有 `.ftl` 文件
- 文件变动时通过 SSE 通知所有连接的客户端
- 客户端收到通知后自动刷新页面

#### 3. 滚动位置保持

使用 `sessionStorage` 保存滚动位置，页面刷新后自动恢复。

#### 4. 错误处理

当访问不存在的文件时，显示友好的 404 错误页面，包含：
- 完整的文件路径
- 项目根目录信息
- 具体的错误原因

### 示例

创建一个 FTL 文件 `example.ftl`:

```ftl
<#-- 示例 FTL 文件 -->
<!DOCTYPE html>
<html>
<head>
    <title>示例</title>
</head>
<body>
    <h1>Hello, FTL!</h1>
    <p>用户: ${user!'Guest'}</p>
</body>
</html>
```

启动服务器：

```bash
node ftl-preview.js
```

访问 `http://localhost:3000/example.ftl` 即可查看文件内容。

修改 `example.ftl` 文件，页面会自动刷新显示最新内容。

### 开发说明

这是一个单文件工具，所有功能都在 `ftl-preview.js` 中实现，不依赖任何第三方包。