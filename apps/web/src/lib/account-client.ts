"use client";

import { snapshotSchema, type Account } from "./account-snapshot";

const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const accountEnabled = Boolean(endpoint?.startsWith("https://") && publicKey);

export async function requestCode(email: string) {
  if (!accountEnabled || !endpoint || !publicKey) throw new Error("账号服务暂未启用。");
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(endpoint, publicKey, {
    auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
  });
  const sent = await client.auth.signInWithOtp({ email });
  if (sent.error) throw new Error("验证码发送失败，请检查邮箱或稍后重试。");

  return async function verify(token: string): Promise<Account> {
    const result = await client.auth.verifyOtp({ email, token, type: "email" });
    const user = result.data.user;
    if (result.error || !user || !result.data.session) throw new Error("验证码错误或已过期。");
    const id = user.id;
    const table = () => client.from("selection_profiles");
    const row = await table().select("snapshot,revision").eq("owner_id", id).maybeSingle();
    const parsed = snapshotSchema.nullable().safeParse(row.data?.snapshot ?? null);
    if (row.error || !parsed.success) {
      await client.auth.signOut({ scope: "local" });
      throw new Error("读取账号档案失败，原资料未更改。");
    }
    let revision: number = row.data?.revision ?? 0;
    return {
      id,
      saved: parsed.data,
      async sync(input) {
        const snapshot = snapshotSchema.parse(input);
        const payload = { snapshot, revision: revision + 1 };
        // Concurrent edits (including two first-time imports) must never silently overwrite one another.
        const query = revision
          ? table().update(payload).eq("owner_id", id).eq("revision", revision)
          : table().insert({ ...payload, owner_id: id });
        const written = await query.select("revision").single();
        if (written.error || !written.data) {
          throw new Error("同步未完成。请检查网络或重新登录以读取其他设备的更新。");
        }
        revision = written.data.revision;
      },
      async signOut() {
        await client.auth.signOut({ scope: "local" });
      },
    };
  };
}
