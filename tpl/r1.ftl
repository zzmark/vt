<#-- 这是一个示例 FTL 文件 -->
<!DOCTYPE html>
<html>
<head>
    <title>示例页面</title>
</head>
<body>
    <h1>欢迎使用 FTL Preview!</h1>
    <p>这是 r1.ftl 文件的内容。</p>
    
    <#-- FreeMarker 变量示例 -->
    <p>用户名: ${user!'未登录'}</p>
    
    <#-- 列表示例 -->
    <#list items![] as item>
        <li>${item}</li>
    </#list>
</body>
</html>

