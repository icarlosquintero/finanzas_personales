import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const DEFAULT_USER_ID = '06920a38-575f-4960-81b3-1496b1cf5785'

function getChileDateInfo() {
  const now = new Date()
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const dateStr = formatter.format(now) // YYYY-MM-DD
  return {
    dateStr,
    monthStr: dateStr.substring(0, 7),
    isoNow: now.toISOString(),
  }
}

function parseWalletAmount(rawAmount, rawCurrency) {
  if (rawAmount === null || rawAmount === undefined) {
    return { amount: 0, currency: rawCurrency || 'CLP' }
  }

  const str = String(rawAmount).trim()
  const upper = str.toUpperCase()

  let currency = rawCurrency ? String(rawCurrency).trim().toUpperCase() : ''
  if (!currency) {
    if (upper.includes('USD') || upper.includes('US$') || upper.includes('U$')) {
      currency = 'USD'
    } else {
      currency = 'CLP'
    }
  }

  // Strip currency symbols, letters, spaces
  let numStr = str.replace(/[^0-9.,-]/g, '').trim()
  if (!numStr) return { amount: 0, currency }

  if (currency === 'USD') {
    // Handle decimals in USD (e.g. 15.50 or 15,50 or 1,250.50)
    if (numStr.includes('.') && numStr.includes(',')) {
      if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
        numStr = numStr.replace(/\./g, '').replace(',', '.')
      } else {
        numStr = numStr.replace(/,/g, '')
      }
    } else if (numStr.includes(',')) {
      const parts = numStr.split(',')
      if (parts[parts.length - 1].length <= 2) {
        numStr = numStr.replace(',', '.')
      } else {
        numStr = numStr.replace(/,/g, '')
      }
    }
    const parsed = Math.abs(parseFloat(numStr))
    return { amount: isNaN(parsed) ? 0 : parsed, currency }
  }

  // CLP: Apple Wallet in Chile formats as "CLP 1,000", "CLP 20,000", "$1.000", "1000"
  // Strip any trailing ",00" or ".00" decimals first
  numStr = numStr.replace(/[.,]00$/, '')
  // Remove remaining thousand separators (. or ,)
  numStr = numStr.replace(/[.,]/g, '')
  const parsed = Math.abs(parseInt(numStr, 10))
  return { amount: isNaN(parsed) ? 0 : parsed, currency: 'CLP' }
}

function inferCategory(merchant, keywordRules = [], explicitCategory = '') {
  if (explicitCategory && String(explicitCategory).trim()) {
    return String(explicitCategory).trim()
  }

  const descLower = (merchant || '').toLowerCase()

  // 1. User's custom keyword rules from Configuración → Palabras Clave
  if (Array.isArray(keywordRules) && keywordRules.length > 0) {
    const match = keywordRules.find(r =>
      r?.keyword && descLower.includes(String(r.keyword).toLowerCase().trim())
    )
    if (match?.category) return match.category
  }

  // 2. Smart built-in fallbacks for common Chilean merchants
  if (/(uber\s*trip|cabify|copec|shell|aramco|petrobras|parking|estacionam|saba|costanera norte|vespucio|ruta del maipo|autopista|tag|marsh|lavado|mr clean)/i.test(descLower)) {
    return 'Auto'
  }
  if (/(enel)/i.test(descLower)) return 'Luz'
  if (/(aguas andinas)/i.test(descLower)) return 'Agua'
  if (/(comunidadfeliz)/i.test(descLower)) return 'Gastos comunes'
  if (/(starlink)/i.test(descLower)) return 'Servicios'
  if (/(google\s*play|youtube|spotify|netflix|apple\.com|icloud)/i.test(descLower)) return 'Suscripciones'
  if (/(cinepolis|cinemark|hoyts|sandbar|luna bar|clandestino|tapas|birra|cerveceria|backroom|punto ticket|wine shop)/i.test(descLower)) {
    return 'Salidas'
  }
  if (/(doite|decathlon|trek|clinica|falabella)/i.test(descLower)) {
    return 'Adicionales'
  }

  return 'Generales'
}

async function getAuthenticatedSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl) {
    throw new Error('Falta NEXT_PUBLIC_SUPABASE_URL en las variables de entorno')
  }

  // Option A (recommended): Service Role Key bypasses RLS cleanly for server webhooks
  if (serviceRoleKey) {
    const client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const userId = process.env.WALLET_USER_ID || DEFAULT_USER_ID
    return { client, userId }
  }

  // Option B (fallback): Email + Password in Vercel env
  const email = process.env.WALLET_USER_EMAIL
  const password = process.env.WALLET_USER_PASSWORD
  if (anonKey && email && password) {
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    if (error || !data?.user) {
      throw new Error('No se pudo autenticar con WALLET_USER_EMAIL/PASSWORD')
    }
    return { client, userId: data.user.id }
  }

  throw new Error('Configura SUPABASE_SERVICE_ROLE_KEY (o WALLET_USER_EMAIL y WALLET_USER_PASSWORD) en Vercel')
}

export async function GET() {
  const hasSecret = !!process.env.WALLET_WEBHOOK_SECRET
  const hasAuth = !!process.env.SUPABASE_SERVICE_ROLE_KEY || (!!process.env.WALLET_USER_EMAIL && !!process.env.WALLET_USER_PASSWORD)
  return NextResponse.json({
    ok: true,
    endpoint: '/api/webhook/wallet',
    ready: hasSecret && hasAuth,
    configured: {
      webhookSecret: hasSecret,
      supabaseServerAuth: hasAuth,
    },
  })
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}))

    // Verify shared secret from header or JSON body
    const expectedSecret = process.env.WALLET_WEBHOOK_SECRET
    if (!expectedSecret) {
      return NextResponse.json(
        { success: false, error: 'Falta configurar WALLET_WEBHOOK_SECRET en Vercel' },
        { status: 500 }
      )
    }

    const providedSecret =
      request.headers.get('x-webhook-secret') ||
      request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      body.secret ||
      ''

    if (providedSecret !== expectedSecret) {
      return NextResponse.json(
        { success: false, error: 'Token secreto inválido' },
        { status: 401 }
      )
    }

    const rawMerchant = body.merchant || body.description || body.name || 'Compra Apple Pay'
    const merchant = String(rawMerchant).trim() || 'Compra Apple Pay'
    const { amount, currency } = parseWalletAmount(body.amount, body.currency)

    if (!amount || amount <= 0) {
      return NextResponse.json(
        { success: false, error: `Monto inválido recibido: "${body.amount}"` },
        { status: 400 }
      )
    }

    const { client: supabase, userId } = await getAuthenticatedSupabase()

    // Fetch user settings (for keywordRules, closedCards, executedTxs)
    const { data: settingsRows } = await supabase
      .from('settings')
      .select('data')
      .eq('user_id', userId)
      .limit(1)

    const userSettings = settingsRows?.[0]?.data || {}
    const closedCards = userSettings.closedCards || {}
    const executedTxs = { ...(userSettings.executedTxs || {}) }
    const keywordRules = userSettings.keywordRules || []

    const paymentMethod = body.paymentMethod || (currency === 'USD' ? 'credit_card_usd' : 'credit_card_clp')
    const category = inferCategory(merchant, keywordRules, body.category)

    const { dateStr, monthStr, isoNow } = getChileDateInfo()
    const txDate = body.date && /^\d{4}-\d{2}-\d{2}/.test(String(body.date))
      ? String(body.date).substring(0, 10)
      : dateStr

    // Respect closed credit card billing cycles (bump month to next month if closed)
    let txMonth = txDate.substring(0, 7) || monthStr
    if (paymentMethod.startsWith('credit_card_') && closedCards[`${paymentMethod}_${txMonth}`]) {
      const [y, m] = txMonth.split('-').map(Number)
      const nextM = m === 12 ? 1 : m + 1
      const nextY = m === 12 ? y + 1 : y
      txMonth = `${nextY}-${String(nextM).padStart(2, '0')}`
    }

    // Deduplication: skip if an identical transaction was created in the last 2 minutes
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString()
    const { data: recentMatches } = await supabase
      .from('transactions')
      .select('id, description, amount, created_at')
      .eq('user_id', userId)
      .eq('amount', amount)
      .eq('month', txMonth)
      .gte('created_at', twoMinutesAgo)

    const dup = (recentMatches || []).find(
      t => (t.description || '').trim().toLowerCase() === merchant.toLowerCase()
    )
    if (dup) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        message: 'Transacción ya registrada recientemente',
        id: dup.id,
      })
    }

    // Insert transaction into Supabase
    const newRow = {
      user_id: userId,
      type: 'expense',
      description: merchant,
      amount,
      currency,
      date: txDate,
      month: txMonth,
      category,
      payment_method: paymentMethod,
      is_paid: false,
      is_applied_to_account: false,
      is_recurring: false,
      apply_savings_pct: true,
      created_at: isoNow,
    }

    const { data: inserted, error: insertError } = await supabase
      .from('transactions')
      .insert(newRow)
      .select()
      .single()

    if (insertError || !inserted) {
      console.error('Wallet webhook insert error:', insertError)
      return NextResponse.json(
        { success: false, error: insertError?.message || 'Error al guardar en Supabase' },
        { status: 500 }
      )
    }

    // Mark as Ejecutado automatically in settings.executedTxs so it counts immediately in Dashboard
    executedTxs[inserted.id] = true
    await supabase
      .from('settings')
      .upsert(
        {
          user_id: userId,
          data: { ...userSettings, executedTxs },
        },
        { onConflict: 'user_id' }
      )

    return NextResponse.json({
      success: true,
      transaction: {
        id: inserted.id,
        description: merchant,
        amount,
        currency,
        category,
        month: txMonth,
        date: txDate,
        paymentMethod,
      },
      message: `Guardado: ${merchant} ($${amount.toLocaleString('es-CL')} ${currency}) en ${category}`,
    })
  } catch (error) {
    console.error('Wallet webhook error:', error)
    return NextResponse.json(
      { success: false, error: error.message || 'Error interno en webhook' },
      { status: 500 }
    )
  }
}
