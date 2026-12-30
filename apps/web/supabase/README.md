# 可选的档案同步

未配置账号服务时，访客可继续在本机保存资料。账号同步由部署方选择启用。

1. 在部署方管理的 Supabase 项目中执行一次 [selection-profiles.sql](./selection-profiles.sql)。表按已验证用户 ID 隔离。保留行级安全策略，切勿向浏览器暴露管理员密钥。
2. 启用[邮箱验证码登录](https://supabase.com/docs/guides/auth/auth-email-passwordless)，在登录邮件模板中显示一次性验证码 {{ .Token }}。配置发信服务与发送频率限制。
3. 在构建 Web 应用之前设置 NEXT_PUBLIC_SUPABASE_URL（HTTPS 项目地址）和 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY（公开发布密钥），重新构建后访问 /account。

## 同步范围

验证邮箱后读取该账号的档案和最多四个对比项目。空账号会先询问是否导入游客资料。点击“同步到账号”才写入结构化档案和对比项目编号。昵称、简历摘录、对话和密钥均不进入同步表。其他设备已写入较新版本时，本次保存将被拒绝，以免覆盖其修改。

账号会话仅在当前页面内存中保存。刷新或退出后回到游客模式，未同步的账号编辑会丢失。退出前请先手动同步。游客的原有数据保留在原浏览器。

## 部署验收

使用两个测试账号和两个独立浏览器。验证 A 首次登录拒绝导入时没有写入、同意后手动同步能在第二台设备找回、B 不可读写 A 的行、并发写入不能覆盖较新版本、退出后仅显示原游客资料。可按 [Supabase 行级安全文档](https://supabase.com/docs/guides/database/postgres/row-level-security)复核策略。
