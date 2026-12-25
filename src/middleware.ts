import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // ログイン・パスワード変更ページは除外
  if (pathname.startsWith('/login') || pathname.startsWith('/change-password')) {
    return NextResponse.next()
  }

  const response = NextResponse.next()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // getClaims() はログインの証明（JWT）の署名をこのサーバー内で確かめる（署名鍵が ES256 のため認証サーバーへの問い合わせ不要）。
  // 期限切れのときは自動で更新してクッキーを書き直す。以前の getUser() はページ移動のたびに認証サーバーへ問い合わせていて遅かった
  const { data } = await supabase.auth.getClaims()

  if (!data?.claims?.sub) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/).*)'],
}
