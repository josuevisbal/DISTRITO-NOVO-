'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

import { crearClienteNavegador } from '@/lib/supabase/navegador'

/** Con Realtime conectado, la red de seguridad refresca solo cada minuto. */
const LATIDO_CONECTADO_MS = 60_000
/** Una ráfaga de cambios (un pedido toca pedidos, comandas y pagos) es un solo refresco. */
const AGRUPAR_MS = 800

/**
 * Programa refrescos sin gastar de más. Cada refresco son varias consultas a Supabase y
 * cada consulta queda en sus registros: refrescar cada 15 s en cada pantalla abierta todo
 * el día era lo que más consumía. Por eso:
 * - una ráfaga de cambios se vuelve un solo refresco;
 * - con la pantalla oculta (celular bloqueado, otra pestaña) no refresca; al volver, una vez;
 * - con Realtime conectado, el refresco periódico se espacia a un minuto.
 *
 * Devuelve `pedir` (refresco agrupado) y `conectado` (lo marca quien escucha Realtime).
 */
export function useProgramadorRefresco(refrescar: () => void, intervaloMs?: number) {
  const fn = useRef(refrescar)
  fn.current = refrescar
  const conectado = useRef(false)
  const pedirRef = useRef<() => void>(() => {})

  useEffect(() => {
    let ultimo = Date.now()
    let espera: ReturnType<typeof setTimeout> | undefined
    let pendiente = false

    const visible = () => document.visibilityState === 'visible'
    const ahora = () => {
      ultimo = Date.now()
      pendiente = false
      fn.current()
    }

    pedirRef.current = () => {
      if (!visible()) {
        pendiente = true
        return
      }
      if (espera) return
      espera = setTimeout(() => {
        espera = undefined
        ahora()
      }, AGRUPAR_MS)
    }

    const alCambiarVisibilidad = () => {
      if (!visible()) return
      const cada = intervaloMs ?? LATIDO_CONECTADO_MS
      if (pendiente || Date.now() - ultimo > cada) ahora()
    }
    document.addEventListener('visibilitychange', alCambiarVisibilidad)

    const id = intervaloMs
      ? setInterval(() => {
          if (!visible()) return
          const cada = conectado.current ? Math.max(intervaloMs, LATIDO_CONECTADO_MS) : intervaloMs
          if (Date.now() - ultimo >= cada - 500) ahora()
        }, intervaloMs)
      : undefined

    return () => {
      pedirRef.current = () => {}
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      if (espera) clearTimeout(espera)
      if (id) clearInterval(id)
    }
  }, [intervaloMs])

  const pedir = useCallback(() => pedirRef.current(), [])
  return { pedir, conectado }
}

/**
 * Escucha cambios en unas tablas y refresca los datos del servidor cuando algo se mueve.
 *
 * No mantiene estado propio: al recibir un cambio pide `router.refresh()`, así la verdad
 * sigue viniendo de la consulta con RLS y no de un estado del navegador que se puede
 * desincronizar.
 *
 * `intervaloMs` es la red de seguridad por si Realtime se cae en una tablet con mala
 * señal: con Realtime caído refresca a ese ritmo; conectado, cada minuto.
 */
export function useRefrescarEnCambios(
  tablas: string[],
  opciones?: { intervaloMs?: number; alConectar?: (enLinea: boolean) => void },
) {
  const router = useRouter()
  const { pedir, conectado } = useProgramadorRefresco(
    () => router.refresh(),
    opciones?.intervaloMs,
  )
  const alConectar = useRef(opciones?.alConectar)
  alConectar.current = opciones?.alConectar

  useEffect(() => {
    const supabase = crearClienteNavegador()
    const canal = supabase.channel('cambios-' + tablas.join('-'))

    for (const tabla of tablas) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, pedir)
    }

    canal.subscribe((estado) => {
      conectado.current = estado === 'SUBSCRIBED'
      alConectar.current?.(conectado.current)
    })

    return () => {
      conectado.current = false
      supabase.removeChannel(canal)
    }
    // tablas se pasa como literal en cada pantalla; se serializa para no re-suscribir de más.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tablas.join('-'), pedir])
}
