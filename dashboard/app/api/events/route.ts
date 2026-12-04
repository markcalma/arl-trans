import { getDataFingerprint } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    start(controller) {
      const send = (data: string) => {
        try {
          controller.enqueue(encoder.encode(`data: ${data}\n\n`))
        } catch {
          // client already disconnected
        }
      }

      const hb = setInterval(() => send('heartbeat'), 30_000)

      let last = getDataFingerprint()
      const check = setInterval(() => {
        try {
          const current = getDataFingerprint()
          if (current !== last) {
            last = current
            send('refresh')
          }
        } catch {
          // DB not ready yet
        }
      }, 5_000)

      request.signal.addEventListener('abort', () => {
        clearInterval(hb)
        clearInterval(check)
        try { controller.close() } catch { /* already closed */ }
      })
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}
