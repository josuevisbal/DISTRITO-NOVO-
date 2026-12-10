import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import type { Database } from '@/lib/database.types'
import { llavePublicable, urlSupabase } from './entorno'

/**
 * Refresca la sesión en cada request y protege el área interna `/app`.
 *
 * Sin esto, un token vencido nunca se renueva y el staff se sale solo. Aquí se hace la
 * única comprobación barata —¿hay sesión?— y la de rol vive en cada pantalla, que es
 * donde se sabe qué rol se necesita.
 */
export async function actualizarSesion(request: NextRequest) {
  // La carta y el seguimiento del comensal no tienen sesión: no hay nada que refrescar ni
  // que consultar a Auth (antes cada visita a la carta pasaba por aquí).
  if (!request.nextUrl.pathname.startsWith('/app')) return NextResponse.next({ request })

  let respuesta = NextResponse.next({ request })

  const supabase = createServerClient<Database>(urlSupabase(), llavePublicable(), {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(nuevas) {
        for (const { name, value } of nuevas) {
          request.cookies.set(name, value)
        }
        respuesta = NextResponse.next({ request })
        for (const { name, value, options } of nuevas) {
          respuesta.cookies.set(name, value, options)
        }
      },
    },
  })

  // getClaims refresca el token si venció y lo valida localmente cuando se puede.
  const { data: sesion } = await supabase.auth.getClaims()
  const user = sesion?.claims?.sub ?? null

  const ruta = request.nextUrl.pathname
  const esArea = ruta.startsWith('/app')
  const esLogin = ruta === '/app/login'

  if (esArea && !esLogin && !user) {
    const destino = request.nextUrl.clone()
    destino.pathname = '/app/login'
    destino.searchParams.set('destino', ruta)
    return NextResponse.redirect(destino)
  }

  if (esLogin && user) {
    const destino = request.nextUrl.clone()
    destino.pathname = '/app'
    destino.search = ''
    return NextResponse.redirect(destino)
  }

  return respuesta
}
