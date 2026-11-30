'use client'
import { useState, useEffect, useRef, useMemo } from 'react'
import Header from '@/components/Header'
import BulkTransactionModal from '@/components/BulkTransactionModal'
import {
  getAllTransactions,
  deleteTransaction,
  getCategories,
  getAccounts,
  toggleTransactionStatus,
  getBudgets,
  getSettings,
  getRecurring,
  generateRecurringForMonth,
  projectYear2027,
} from '@/lib/db'
import { formatCurrency, calculateTotal } from '@/lib/utils'
import { usePrivacyMode } from '@/lib/privacy'

const MONTH_NAMES_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const MONTH_NAMES_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

export default function Gastos() {
  const [isPrivate] = usePrivacyMode()
  const [mounted, setMounted] = useState(false)
  const [transactions, setTransactions] = useState([])
  const [allBudgets, setAllBudgets] = useState([])
  const [settings, setSettings] = useState({ usdCardExchangeRate: 950 })
  const [recurringItems, setRecurringItems] = useState([])
  const [categories, setCategories] = useState([])
  const [accounts, setAccounts] = useState([])

  // Active month YYYY-MM (defaults to current month)
  const [selectedMonth, setSelectedMonth] = useState('')
  // View mode: 'indicators' (default BI hub) or 'ledger' (flat transactions table)
  const [viewMode, setViewMode] = useState('indicators')
  // Channel filter: 'all', 'credit_card_clp', 'credit_card_usd', 'cash_accounts'
  const [channelFilter, setChannelFilter] = useState('all')
  // Category matrix sort: 'spend', 'variance', 'mom'
  const [catSortBy, setCatSortBy] = useState('spend')
  // Expanded category in matrix drill-down
  const [expandedCategory, setExpandedCategory] = useState(null)
  // Concept filter in Gastos Hormiga: 'variables' (only non-recurring) or 'all'
  const [conceptMode, setConceptMode] = useState('variables')

  // Ledger advanced filter states
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedMethod, setSelectedMethod] = useState('')
  const [selectedStatus, setSelectedStatus] = useState('')
  const [selectedRecurring, setSelectedRecurring] = useState('')

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState(null)

  const monthsContainerRef = useRef(null)
  const activeMonthRef = useRef(null)

  const getCurrentMonthStr = () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    return `${y}-${m}`
  }

  const getMonthBounds = (monthStr) => {
    const [y, m] = monthStr.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    return {
      first: `${monthStr}-01`,
      last: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
      daysInMonth: lastDay,
    }
  }

  const getPrevMonthStr = (monthStr, offset = 1) => {
    if (!monthStr) return ''
    const [y, m] = monthStr.split('-').map(Number)
    const d = new Date(y, m - 1 - offset, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }

  const loadData = async (monthToGen) => {
    const targetM = monthToGen || selectedMonth || getCurrentMonthStr()
    await generateRecurringForMonth(targetM)
    const s = await getSettings()
    const executedMap = s.executedTxs || {}
    const outOfBudgetMap = s.outOfBudgetTxs || {}
    const [allTxs, accs, cats, budgetsData, recs] = await Promise.all([
      getAllTransactions(executedMap, outOfBudgetMap),
      getAccounts(),
      getCategories(),
      getBudgets(),
      getRecurring(),
    ])
    setSettings(s)
    setTransactions(allTxs)
    setAllBudgets(budgetsData || [])
    setRecurringItems(recs || [])
    const allKnownCats = new Set(cats)
    allTxs.forEach(t => { if (t.category && t.type === 'expense') allKnownCats.add(t.category) })
    setCategories(Array.from(allKnownCats).sort((a, b) => a.localeCompare(b, 'es')))
    setAccounts(accs)
  }

  useEffect(() => {
    const curM = getCurrentMonthStr()
    setSelectedMonth(curM)
    const bounds = getMonthBounds(curM)
    setStartDate(bounds.first)
    setEndDate(bounds.last)
    projectYear2027().then(() => loadData(curM)).then(() => setMounted(true))
  }, [])

  // Horizontal scroll inside the month pills container only (never shifting page viewport)
  useEffect(() => {
    if (mounted && activeMonthRef.current && monthsContainerRef.current) {
      const scroll = () => {
        if (activeMonthRef.current && monthsContainerRef.current) {
          const container = monthsContainerRef.current
          const btn = activeMonthRef.current
          container.scrollLeft = Math.max(0, btn.offsetLeft - container.offsetLeft - 4)
        }
      }
      scroll()
      requestAnimationFrame(scroll)
    }
  }, [mounted, selectedMonth])

  const selectedYear = selectedMonth ? Number(selectedMonth.split('-')[0]) : new Date().getFullYear()

  const handleSelectMonth = async (monthIndex, yearOverride = null) => {
    const y = yearOverride || selectedYear || new Date().getFullYear()
    const mStr = `${y}-${String(monthIndex + 1).padStart(2, '0')}`
    const bounds = getMonthBounds(mStr)
    setSelectedMonth(mStr)
    setStartDate(bounds.first)
    setEndDate(bounds.last)
    setExpandedCategory(null)
    await generateRecurringForMonth(mStr)
    await loadData(mStr)
  }

  const handleSelectYear = async (yearNum) => {
    if (yearNum === selectedYear) return
    const now = new Date()
    const defaultMonthIdx = yearNum === now.getFullYear()
      ? Math.max(yearNum === 2026 ? 5 : 0, now.getMonth())
      : (yearNum === 2026 ? 11 : 0)
    await handleSelectMonth(defaultMonthIdx, yearNum)
  }

  const isMonthActive = (monthIndex) => {
    const y = selectedYear || new Date().getFullYear()
    const mStr = `${y}-${String(monthIndex + 1).padStart(2, '0')}`
    return selectedMonth === mStr
  }

  const handleTogglePaid = async (tx) => {
    const isExecuted = tx.isExecuted
    let nextIsPaid = tx.isPaid
    let nextIsExecuted = isExecuted

    if (tx.isPaid) {
      nextIsPaid = false
      nextIsExecuted = false
    } else if (isExecuted) {
      nextIsPaid = true
      nextIsExecuted = false
    } else {
      nextIsExecuted = true
    }

    setTransactions(prev => prev.map(t =>
      t.id === tx.id ? { ...t, isPaid: nextIsPaid, isExecuted: nextIsExecuted } : t
    ))
    await toggleTransactionStatus(tx)
    await loadData(selectedMonth)
  }

  const handleDelete = async (id) => {
    if (confirm('¿Eliminar este gasto?')) {
      setTransactions(prev => prev.filter(t => t.id !== id))
      await deleteTransaction(id)
      await loadData(selectedMonth)
    }
  }

  const handleEdit = (tx) => {
    setEditingItem(tx)
    setIsModalOpen(true)
  }

  const handleAddNew = () => {
    setEditingItem(null)
    setIsModalOpen(true)
  }

  const handleModalClose = () => {
    setIsModalOpen(false)
    setEditingItem(null)
  }

  const handleItemChanged = async () => {
    await loadData(selectedMonth)
  }

  const getPaymentMethodLabel = (method) => {
    switch (method) {
      case 'credit_card_clp': return 'Tarjeta CLP'
      case 'credit_card_usd': return 'Tarjeta USD'
      case 'cash': return 'Efectivo'
      case 'transfer': return 'Transferencia'
      default: {
        const acc = accounts.find(a => a.id === method)
        return acc ? acc.name : method
      }
    }
  }

  const handleClearFilters = () => {
    const curM = getCurrentMonthStr()
    const bounds = getMonthBounds(curM)
    setSelectedMonth(curM)
    setStartDate(bounds.first)
    setEndDate(bounds.last)
    setChannelFilter('all')
    setSearchQuery('')
    setSelectedCategory('')
    setSelectedMethod('')
    setSelectedStatus('')
    setSelectedRecurring('')
  }

  // ─── Core Financial Rules (100% aligned with Dashboard & Presupuestos) ─────
  const usdRate = Number(settings?.usdCardExchangeRate ?? 950)

  const getTxMonth = (t) => t.month || (t.date ? t.date.substring(0, 7) : '')

  const isCardPayment = (method) =>
    method === 'credit_card_clp' || method === 'credit_card_usd'

  // Countable rule: non-recurring card/cash OR executed/paid recurring
  const isTxCountable = (t) => !t.isRecurring || t.isExecuted || t.isPaid

  const getAmtCLP = (t) => {
    const amt = Number(t.amount) || 0
    if (t.currency === 'USD' || t.paymentMethod === 'credit_card_usd') {
      return amt * usdRate
    }
    return amt
  }

  const matchesChannelFilter = (t, ch = channelFilter) => {
    if (ch === 'all') return true
    if (ch === 'credit_card_clp') return t.paymentMethod === 'credit_card_clp' && t.currency !== 'USD'
    if (ch === 'credit_card_usd') return t.paymentMethod === 'credit_card_usd' || t.currency === 'USD'
    if (ch === 'cash_accounts') return !isCardPayment(t.paymentMethod) && t.currency !== 'USD'
    return true
  }

  // Helper to resolve budget for any month (with nearest-month inheritance like Presupuestos)
  const getBudgetForMonth = (monthStr) => {
    if (!monthStr || !allBudgets.length) return []
    let b = allBudgets.find(x => x.month === monthStr && x.items?.length > 0)
    if (!b) {
      const prev = allBudgets
        .filter(pb => pb.month < monthStr && pb.items?.length > 0)
        .sort((a, z) => z.month.localeCompare(a.month))
      const fut = allBudgets
        .filter(pb => pb.month > monthStr && pb.items?.length > 0)
        .sort((a, z) => a.month.localeCompare(z.month))
      b = prev[0] || fut[0]
    }
    return b?.items || []
  }

  // Compute budget limit in CLP for a category given active channelFilter
  const getCategoryBudgetCLP = (budgetItems, cat, ch = channelFilter) => {
    const item = budgetItems.find(i => i.category === cat)
    if (!item) return 0
    const cardCLP = item.limitCard !== undefined && item.limitCard !== null && item.limitCard !== ''
      ? Number(item.limitCard) || 0
      : (item.limit ? Number(item.limit) || 0 : 0)
    const cashCLP = Number(item.limitCash) || 0
    const cardUSD = (Number(item.limitUSD) || 0) * usdRate

    if (ch === 'credit_card_clp') return cardCLP
    if (ch === 'credit_card_usd') return cardUSD
    if (ch === 'cash_accounts') return cashCLP
    return cardCLP + cashCLP + cardUSD
  }

  // ─── Analytics Computations for Selected Month & Historical Months ─────────
  const analytics = useMemo(() => {
    if (!selectedMonth) return null
    const prevMonth1 = getPrevMonthStr(selectedMonth, 1)
    const prevMonth2 = getPrevMonthStr(selectedMonth, 2)
    const prevMonth3 = getPrevMonthStr(selectedMonth, 3)

    const budgetItemsCurrent = getBudgetForMonth(selectedMonth)

    // Filter expenses by month & channel
    const expensesForMonth = (mStr, ch = channelFilter, onlyCountable = true) =>
      transactions.filter(t =>
        t.type === 'expense' &&
        getTxMonth(t) === mStr &&
        matchesChannelFilter(t, ch) &&
        (!onlyCountable || isTxCountable(t))
      )

    const currentCountableTxs = expensesForMonth(selectedMonth, channelFilter, true)
    const currentAllScheduledTxs = expensesForMonth(selectedMonth, channelFilter, false)
    const unexecutedRecurringTxs = currentAllScheduledTxs.filter(t => !isTxCountable(t))

    const prev1Txs = expensesForMonth(prevMonth1, channelFilter, true)
    const prev2Txs = expensesForMonth(prevMonth2, channelFilter, true)
    const prev3Txs = expensesForMonth(prevMonth3, channelFilter, true)

    const sumCLP = (list) => list.reduce((s, t) => s + getAmtCLP(t), 0)

    const totalSpendCLP = sumCLP(currentCountableTxs)
    const unexecutedRecurringCLP = sumCLP(unexecutedRecurringTxs)
    const prev1SpendCLP = sumCLP(prev1Txs)
    const prev2SpendCLP = sumCLP(prev2Txs)
    const prev3SpendCLP = sumCLP(prev3Txs)

    const momTotalPct = prev1SpendCLP > 0
      ? ((totalSpendCLP - prev1SpendCLP) / prev1SpendCLP) * 100
      : null
    const momTotalDiff = totalSpendCLP - prev1SpendCLP

    // Channel breakdown for current month (always across all channels for context)
    const allChannelsCurrentTxs = expensesForMonth(selectedMonth, 'all', true)
    const spendCardCLP = sumCLP(allChannelsCurrentTxs.filter(t => matchesChannelFilter(t, 'credit_card_clp')))
    const spendCardUSD_CLP = sumCLP(allChannelsCurrentTxs.filter(t => matchesChannelFilter(t, 'credit_card_usd')))
    const spendCardUSD_Orig = allChannelsCurrentTxs
      .filter(t => matchesChannelFilter(t, 'credit_card_usd'))
      .reduce((s, t) => s + (Number(t.amount) || 0), 0)
    const spendCashCLP = sumCLP(allChannelsCurrentTxs.filter(t => matchesChannelFilter(t, 'cash_accounts')))

    // Fixed (Recurring) vs Variable (Discretionary)
    const fixedTxs = currentCountableTxs.filter(t => t.isRecurring)
    const variableTxs = currentCountableTxs.filter(t => !t.isRecurring)
    const fixedSpendCLP = sumCLP(fixedTxs)
    const variableSpendCLP = sumCLP(variableTxs)
    const fixedPct = totalSpendCLP > 0 ? (fixedSpendCLP / totalSpendCLP) * 100 : 0
    const variablePct = totalSpendCLP > 0 ? (variableSpendCLP / totalSpendCLP) * 100 : 0

    // Out-of-budget (NO PPTO) vs Ordinary spend
    const outOfBudgetCLP = sumCLP(currentCountableTxs.filter(t => t.isOutOfBudget))
    const ordinarySpendCLP = totalSpendCLP - outOfBudgetCLP

    // Total Budget for active channelFilter
    const allCatsSet = new Set([
      ...categories,
      ...budgetItemsCurrent.map(i => i.category),
      ...currentAllScheduledTxs.map(t => t.category || 'Sin categoría'),
      ...prev1Txs.map(t => t.category || 'Sin categoría'),
    ])

    let totalBudgetCLP = 0
    budgetItemsCurrent.forEach(i => {
      totalBudgetCLP += getCategoryBudgetCLP(budgetItemsCurrent, i.category, channelFilter)
    })

    const budgetExecutionPct = totalBudgetCLP > 0 ? (ordinarySpendCLP / totalBudgetCLP) * 100 : 0
    const budgetVarianceCLP = totalBudgetCLP - ordinarySpendCLP // positive = under budget (available), negative = over budget

    // Incomes for selectedMonth
    const monthIncomes = transactions.filter(t => t.type === 'income' && getTxMonth(t) === selectedMonth)
    const totalIncomeCLP = monthIncomes.reduce((s, t) => s + getAmtCLP(t), 0)
    const incomeConsumedPct = totalIncomeCLP > 0 ? (totalSpendCLP / totalIncomeCLP) * 100 : 0
    const netCashFlowCLP = totalIncomeCLP - totalSpendCLP

    // Variable Daily Burn Rate & End-of-Month Projection
    const bounds = getMonthBounds(selectedMonth)
    const todayStr = new Date().toISOString().substring(0, 7)
    const isCurrentRealMonth = selectedMonth === todayStr
    const daysElapsed = isCurrentRealMonth
      ? Math.max(1, Math.min(new Date().getDate(), bounds.daysInMonth))
      : bounds.daysInMonth
    const dailyVariableRate = variableSpendCLP / daysElapsed
    const projectedVariableEOM = isCurrentRealMonth
      ? dailyVariableRate * bounds.daysInMonth
      : variableSpendCLP
    const projectedTotalEOM = fixedSpendCLP + unexecutedRecurringCLP + projectedVariableEOM

    // ─── Block 2: Category Performance Matrix ────────────────────────────────
    const categoryRows = []
    for (const cat of allCatsSet) {
      if (!cat || cat === 'Ingresos') continue
      const catTxs = currentCountableTxs.filter(t => (t.category || 'Sin categoría') === cat)
      const catAllScheduled = currentAllScheduledTxs.filter(t => (t.category || 'Sin categoría') === cat)
      const catPendingRec = catAllScheduled.filter(t => !isTxCountable(t))

      const catPrev1 = prev1Txs.filter(t => (t.category || 'Sin categoría') === cat)
      const catPrev2 = prev2Txs.filter(t => (t.category || 'Sin categoría') === cat)
      const catPrev3 = prev3Txs.filter(t => (t.category || 'Sin categoría') === cat)

      const spendCLP = sumCLP(catTxs)
      const pendingRecCLP = sumCLP(catPendingRec)
      const spendUSDOrig = catTxs
        .filter(t => t.currency === 'USD' || t.paymentMethod === 'credit_card_usd')
        .reduce((s, t) => s + (Number(t.amount) || 0), 0)

      const p1CLP = sumCLP(catPrev1)
      const p2CLP = sumCLP(catPrev2)
      const p3CLP = sumCLP(catPrev3)

      // Average of closed prior months that had activity
      const closedMonthsWithData = [p1CLP, p2CLP, p3CLP].filter(v => v > 0)
      const avg3M = closedMonthsWithData.length > 0
        ? (p1CLP + p2CLP + p3CLP) / 3
        : 0

      const budgetCLP = getCategoryBudgetCLP(budgetItemsCurrent, cat, channelFilter)
      const catOutOfBudgetCLP = sumCLP(catTxs.filter(t => t.isOutOfBudget))
      const catOrdinarySpendCLP = spendCLP - catOutOfBudgetCLP

      if (spendCLP === 0 && pendingRecCLP === 0 && budgetCLP === 0 && p1CLP === 0 && avg3M === 0) {
        continue
      }

      const sharePct = totalSpendCLP > 0 ? (spendCLP / totalSpendCLP) * 100 : 0
      const budgetPct = budgetCLP > 0 ? (catOrdinarySpendCLP / budgetCLP) * 100 : null
      const budgetDiff = budgetCLP > 0 ? budgetCLP - catOrdinarySpendCLP : -catOrdinarySpendCLP
      const momPct = p1CLP > 0 ? ((spendCLP - p1CLP) / p1CLP) * 100 : (spendCLP > 0 ? 100 : 0)
      const momDiff = spendCLP - p1CLP
      const txCount = catTxs.length
      const avgTicket = txCount > 0 ? spendCLP / txCount : 0
      const fixedInCatCLP = sumCLP(catTxs.filter(t => t.isRecurring))

      // Installment badges for this category
      const recurringTotalMonths = settings?.recurringTotalMonths || {}
      const cuotaBadges = []
      for (const tx of catAllScheduled) {
        if (!tx.isRecurring) continue
        const descKey = tx.description?.toLowerCase().trim()
        const rec = recurringItems.find(r => r.description?.toLowerCase().trim() === descKey)
        if (!rec) continue
        const totalMonths = recurringTotalMonths[rec.id]
        if (!totalMonths) continue
        const createdMonth = rec.createdAt ? rec.createdAt.substring(0, 7) : null
        if (!createdMonth) continue
        const [cy, cm] = createdMonth.split('-').map(Number)
        const [ny, nm] = selectedMonth.split('-').map(Number)
        const elapsed = (ny - cy) * 12 + (nm - cm) + 1
        if (elapsed >= 1 && elapsed <= totalMonths) {
          cuotaBadges.push({
            id: rec.id,
            desc: rec.description,
            cuotaNum: elapsed,
            totalMonths,
            done: elapsed >= totalMonths,
          })
        }
      }

      // Concept sub-aggregation inside this category for drill-down
      const conceptMap = {}
      catAllScheduled.forEach(t => {
        const key = (t.description || 'Sin concepto').trim()
        const norm = key.toLowerCase()
        if (!conceptMap[norm]) {
          conceptMap[norm] = { label: key, count: 0, totalCLP: 0 }
        }
        conceptMap[norm].count += 1
        conceptMap[norm].totalCLP += getAmtCLP(t)
      })
      const topConceptsInCat = Object.values(conceptMap).sort((a, b) => b.totalCLP - a.totalCLP)

      categoryRows.push({
        category: cat,
        spendCLP,
        pendingRecCLP,
        spendUSDOrig,
        sharePct,
        budgetCLP,
        budgetPct,
        budgetDiff,
        catOutOfBudgetCLP,
        p1CLP,
        avg3M,
        momPct,
        momDiff,
        txCount,
        avgTicket,
        fixedInCatCLP,
        cuotaBadges,
        topConceptsInCat,
        transactions: catAllScheduled.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
      })
    }

    // Sort category rows
    categoryRows.sort((a, b) => {
      if (catSortBy === 'variance') {
        // Most over-budget first (most negative budgetDiff)
        return a.budgetDiff - b.budgetDiff
      }
      if (catSortBy === 'mom') {
        return b.momDiff - a.momDiff
      }
      return (b.spendCLP + b.pendingRecCLP) - (a.spendCLP + a.pendingRecCLP)
    })

    // ─── Block 3A: Detector de Conceptos Repetidos / "Gastos Hormiga" ────────
    const normalizeText = (str) =>
      (str || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

    const buildConceptMap = (txList) => {
      const map = {}
      txList.forEach(t => {
        if (conceptMode === 'variables' && t.isRecurring) return
        const norm = normalizeText(t.description)
        if (!norm) return
        if (!map[norm]) {
          map[norm] = {
            norm,
            display: t.description.trim(),
            category: t.category || 'Generales',
            count: 0,
            totalCLP: 0,
            isRecurring: !!t.isRecurring,
          }
        }
        map[norm].count += 1
        map[norm].totalCLP += getAmtCLP(t)
      })
      return map
    }

    const curConceptMap = buildConceptMap(currentCountableTxs)
    const prevConceptMap = buildConceptMap(prev1Txs)

    const topConcepts = Object.values(curConceptMap)
      .map(c => {
        const prev = prevConceptMap[c.norm]
        const prevCLP = prev ? prev.totalCLP : 0
        const prevCount = prev ? prev.count : 0
        return {
          ...c,
          avgTicket: c.count > 0 ? c.totalCLP / c.count : 0,
          prevCLP,
          prevCount,
          diffCLP: c.totalCLP - prevCLP,
          diffCount: c.count - prevCount,
          shareOfTotal: totalSpendCLP > 0 ? (c.totalCLP / totalSpendCLP) * 100 : 0,
        }
      })
      .sort((a, b) => b.totalCLP - a.totalCLP)
      .slice(0, 10)

    // ─── Block 3B: Active Installments Thermometer (Cuotas) ──────────────────
    const activeInstallments = []
    const recurringTotalMonths = settings?.recurringTotalMonths || {}
    let totalMonthlyCuotasCLP = 0
    let totalFutureCuotasCLP = 0
    let freeingSoonCLP = 0

    for (const rec of recurringItems) {
      if (rec.type !== 'expense') continue
      const totalMonths = Number(recurringTotalMonths[rec.id] || 0)
      if (!totalMonths || totalMonths <= 0) continue
      const createdMonth = rec.createdAt ? rec.createdAt.substring(0, 7) : null
      if (!createdMonth) continue
      const [cy, cm] = createdMonth.split('-').map(Number)
      const [ny, nm] = selectedMonth.split('-').map(Number)
      const elapsed = (ny - cy) * 12 + (nm - cm) + 1
      if (elapsed >= 1 && elapsed <= totalMonths) {
        const quotaCLP = rec.currency === 'USD' || rec.paymentMethod === 'credit_card_usd'
          ? Number(rec.amount) * usdRate
          : Number(rec.amount)
        const remainingAfterThis = Math.max(0, totalMonths - elapsed)
        const futureCommitment = quotaCLP * remainingAfterThis
        totalMonthlyCuotasCLP += quotaCLP
        totalFutureCuotasCLP += futureCommitment
        if (remainingAfterThis <= 1) {
          freeingSoonCLP += quotaCLP
        }
        activeInstallments.push({
          id: rec.id,
          description: rec.description,
          category: rec.category || 'Cuotas',
          quotaCLP,
          elapsed,
          totalMonths,
          remainingAfterThis,
          futureCommitment,
        })
      }
    }
    activeInstallments.sort((a, b) => a.remainingAfterThis - b.remainingAfterThis)

    // ─── Block 4: Multi-Month Historical Evolution Matrix (Rolling up to 6M from 2026-06) ──
    const historyMonths = []
    for (let offset = 5; offset >= 0; offset--) {
      const mStr = offset === 0 ? selectedMonth : getPrevMonthStr(selectedMonth, offset)
      if (mStr < '2026-06') continue
      const [hy, hm] = mStr.split('-').map(Number)
      const shortYr = String(hy).slice(-2)
      const crossYear = hy !== Number(selectedMonth.split('-')[0])
      historyMonths.push({
        monthStr: mStr,
        shortLabel: crossYear || hy >= 2027 ? `${MONTH_NAMES_SHORT[hm - 1]} ${shortYr}` : MONTH_NAMES_SHORT[hm - 1],
        fullLabel: `${MONTH_NAMES_FULL[hm - 1]} ${hy}`,
      })
    }

    const historyCategoryRows = []
    for (const cat of allCatsSet) {
      if (!cat || cat === 'Ingresos') continue
      const monthlyValues = historyMonths.map(hm => {
        const txsM = expensesForMonth(hm.monthStr, channelFilter, true)
          .filter(t => (t.category || 'Sin categoría') === cat)
        return sumCLP(txsM)
      })
      const totalAcrossMonths = monthlyValues.reduce((s, v) => s + v, 0)
      if (totalAcrossMonths === 0) continue

      // Historical average across active months (excluding leading zero months before user started tracking)
      const nonZeroVals = monthlyValues.filter(v => v > 0)
      const avgMonthly = nonZeroVals.length > 0
        ? nonZeroVals.reduce((s, v) => s + v, 0) / nonZeroVals.length
        : 0

      const lastVal = monthlyValues[monthlyValues.length - 1] || 0
      const prevVals = monthlyValues.slice(0, -1).filter(v => v > 0)
      const prevAvg = prevVals.length > 0
        ? prevVals.reduce((s, v) => s + v, 0) / prevVals.length
        : 0

      let trend = 'stable'
      let trendPct = 0
      if (prevAvg > 0) {
        trendPct = ((lastVal - prevAvg) / prevAvg) * 100
        if (trendPct > 12) trend = 'up'
        else if (trendPct < -12) trend = 'down'
      }

      historyCategoryRows.push({
        category: cat,
        monthlyValues,
        totalAcrossMonths,
        avgMonthly,
        lastVal,
        trend,
        trendPct,
      })
    }
    historyCategoryRows.sort((a, b) => b.lastVal - a.lastVal || b.avgMonthly - a.avgMonthly)

    const historyMonthTotals = historyMonths.map((hm, idx) => {
      const spendM = historyCategoryRows.reduce((s, r) => s + r.monthlyValues[idx], 0)
      const incM = transactions
        .filter(t => t.type === 'income' && getTxMonth(t) === hm.monthStr)
        .reduce((s, t) => s + getAmtCLP(t), 0)
      return {
        monthStr: hm.monthStr,
        spendM,
        incM,
        netM: incM - spendM,
      }
    })

    return {
      prevMonth1,
      totalSpendCLP,
      unexecutedRecurringCLP,
      prev1SpendCLP,
      momTotalPct,
      momTotalDiff,
      spendCardCLP,
      spendCardUSD_CLP,
      spendCardUSD_Orig,
      spendCashCLP,
      fixedSpendCLP,
      variableSpendCLP,
      fixedPct,
      variablePct,
      outOfBudgetCLP,
      ordinarySpendCLP,
      totalBudgetCLP,
      budgetExecutionPct,
      budgetVarianceCLP,
      totalIncomeCLP,
      incomeConsumedPct,
      netCashFlowCLP,
      dailyVariableRate,
      projectedTotalEOM,
      daysElapsed,
      daysInMonth: bounds.daysInMonth,
      categoryRows,
      topConcepts,
      activeInstallments,
      totalMonthlyCuotasCLP,
      totalFutureCuotasCLP,
      freeingSoonCLP,
      historyMonths,
      historyCategoryRows,
      historyMonthTotals,
    }
  }, [transactions, allBudgets, settings, recurringItems, categories, selectedMonth, channelFilter, catSortBy, conceptMode, usdRate])

  // ─── Flat Ledger Filtered Transactions (for View 2: Sábana de Movimientos) ─
  const filteredTxs = useMemo(() => {
    return [...transactions]
      .filter(t => t.type === 'expense')
      .filter(t => {
        const txM = getTxMonth(t)
        if (selectedMonth && txM !== selectedMonth) return false
        if (!matchesChannelFilter(t, channelFilter)) return false
        if (searchQuery.trim() && !(t.description || '').toLowerCase().includes(searchQuery.toLowerCase())) return false
        if (selectedCategory && t.category !== selectedCategory) return false
        if (selectedMethod && t.paymentMethod !== selectedMethod) return false
        if (selectedStatus) {
          if (selectedStatus === 'paid' && !t.isPaid) return false
          if (selectedStatus === 'executed' && (!t.isExecuted || t.isPaid)) return false
          if (selectedStatus === 'pending' && (t.isExecuted || t.isPaid)) return false
        }
        if (selectedRecurring) {
          const isRecFilter = selectedRecurring === 'recurring'
          if (!!t.isRecurring !== isRecFilter) return false
        }
        return true
      })
      .sort((a, b) => {
        const getTs = (tx) => {
          const datePart = tx.date || (tx.createdAt ? tx.createdAt.split('T')[0] : '1970-01-01')
          const timePart = tx.createdAt ? tx.createdAt.split('T')[1] : '00:00:00.000Z'
          return new Date(`${datePart}T${timePart}`).getTime()
        }
        return getTs(b) - getTs(a)
      })
  }, [transactions, selectedMonth, channelFilter, searchQuery, selectedCategory, selectedMethod, selectedStatus, selectedRecurring])

  const selectedMonthIndex = selectedMonth ? Number(selectedMonth.split('-')[1]) - 1 : new Date().getMonth()
  const selectedMonthLabel = MONTH_NAMES_FULL[selectedMonthIndex] || selectedMonth
  const prevMonthIndex = (selectedMonthIndex - 1 + 12) % 12
  const prevMonthLabel = MONTH_NAMES_SHORT[prevMonthIndex]

  return (
    <>
      <div className="animate-fadeIn">
        <Header title="Indicadores y Gastos" />

        <div className="container">
          {/* Sticky Period & View Mode Header */}
          <div
            className="sticky-filter-header"
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 90,
              backgroundColor: 'var(--bg-primary)',
              paddingTop: '8px',
              paddingBottom: '8px',
              marginBottom: '14px',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <div className="card" style={{ padding: '10px 12px' }}>
              {/* Row 1: Period Selector */}
              <div style={{ display: 'flex', flexWrap: 'nowrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between', width: '100%', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                    Año:
                  </span>
                  <div style={{ display: 'inline-flex', backgroundColor: 'var(--bg-tertiary)', padding: '2px', borderRadius: '8px', gap: '2px' }}>
                    {[2026, 2027].map(yr => {
                      const isYrActive = selectedYear === yr
                      return (
                        <button
                          key={yr}
                          onClick={() => handleSelectYear(yr)}
                          style={{
                            padding: '3px 8px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            borderRadius: '6px',
                            border: 'none',
                            cursor: 'pointer',
                            backgroundColor: isYrActive ? 'var(--bg-secondary)' : 'transparent',
                            color: isYrActive ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                            boxShadow: isYrActive ? 'var(--shadow-sm)' : 'none',
                          }}
                        >
                          {yr}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div
                  ref={monthsContainerRef}
                  className="hide-scrollbar"
                  style={{ display: 'flex', flexWrap: 'nowrap', gap: '6px', alignItems: 'center', overflowX: 'auto', flex: 1, minWidth: 0, marginLeft: '4px' }}
                >
                  {MONTH_NAMES_FULL
                    .map((monthNameFull, index) => ({ monthNameFull, index }))
                    .filter(({ index }) => selectedYear === 2026 ? index >= 5 : true)
                    .map(({ monthNameFull, index }) => {
                      const monthNameShort = MONTH_NAMES_SHORT[index]
                      const active = isMonthActive(index)
                      return (
                        <button
                          key={monthNameShort}
                          ref={active ? activeMonthRef : null}
                          onClick={() => handleSelectMonth(index)}
                          className={`btn ${active ? 'btn-primary' : 'btn-secondary'}`}
                          style={{
                            padding: active ? '4px 14px' : '4px 10px',
                            fontSize: '0.78rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            borderRadius: '20px',
                            flex: '0 0 auto',
                            fontWeight: active ? 700 : 500,
                            backgroundColor: active ? 'var(--color-accent)' : 'var(--bg-tertiary)',
                            borderColor: active ? 'var(--color-accent)' : 'var(--color-border)',
                            color: active ? 'white' : 'var(--color-text)',
                          }}
                        >
                          {active ? monthNameFull : monthNameShort}
                        </button>
                      )
                    })}
                </div>
              </div>

              {/* Row 2: View Switcher + Channel Filter */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                {/* View Mode Toggle */}
                <div style={{ display: 'inline-flex', backgroundColor: 'var(--bg-tertiary)', padding: '3px', borderRadius: '10px', gap: '4px' }}>
                  <button
                    onClick={() => setViewMode('indicators')}
                    style={{
                      padding: '5px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: viewMode === 'indicators' ? 'var(--bg-secondary)' : 'transparent',
                      color: viewMode === 'indicators' ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                      boxShadow: viewMode === 'indicators' ? 'var(--shadow-sm)' : 'none',
                    }}
                  >
                    📊 Indicadores por Categoría
                  </button>
                  <button
                    onClick={() => setViewMode('ledger')}
                    style={{
                      padding: '5px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: viewMode === 'ledger' ? 'var(--bg-secondary)' : 'transparent',
                      color: viewMode === 'ledger' ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                      boxShadow: viewMode === 'ledger' ? 'var(--shadow-sm)' : 'none',
                    }}
                  >
                    📋 Sábana de Movimientos ({filteredTxs.length})
                  </button>
                </div>

                {/* Channel Filter Pills */}
                <div className="hide-scrollbar" style={{ display: 'flex', gap: '6px', overflowX: 'auto', maxWidth: '100%' }}>
                  {[
                    { id: 'all', label: 'Todos los canales' },
                    { id: 'credit_card_clp', label: '💳 Tarjeta CLP' },
                    { id: 'credit_card_usd', label: '🌎 Tarjeta USD' },
                    { id: 'cash_accounts', label: '🏦 Efectivo / Ctas' },
                  ].map(ch => {
                    const active = channelFilter === ch.id
                    return (
                      <button
                        key={ch.id}
                        onClick={() => setChannelFilter(ch.id)}
                        style={{
                          padding: '4px 10px',
                          fontSize: '0.72rem',
                          fontWeight: active ? 700 : 500,
                          borderRadius: '8px',
                          border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                          backgroundColor: active ? 'rgba(255, 107, 53, 0.12)' : 'var(--bg-secondary)',
                          color: active ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                          whiteSpace: 'nowrap',
                          cursor: 'pointer',
                        }}
                      >
                        {ch.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════════════════════════════════════════════════════════════
              VIEW 1: FINANCIAL INDICATORS & CATEGORY ANALYTICS HUB
             ═══════════════════════════════════════════════════════════════════ */}
          {viewMode === 'indicators' && analytics && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

              {/* ── BLOCK 1: 4 EXECUTIVE MONTHLY KPI CARDS ─────────────────── */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px' }}>

                {/* KPI 1: Gasto Consolidado & MoM */}
                <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid var(--color-danger)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      GASTO EJECUTADO ({selectedMonthLabel})
                    </span>
                    {analytics.momTotalPct !== null && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '6px',
                          backgroundColor: analytics.momTotalDiff > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                          color: analytics.momTotalDiff > 0 ? 'var(--color-danger)' : 'var(--color-success)',
                          whiteSpace: 'nowrap',
                        }}
                        title={`Mes anterior (${prevMonthLabel}): ${formatCurrency(analytics.prev1SpendCLP, 'CLP')}`}
                      >
                        {analytics.momTotalDiff > 0 ? '▲' : '▼'} {Math.abs(analytics.momTotalPct).toFixed(1)}% vs {prevMonthLabel}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-text)', fontVariantNumeric: 'tabular-nums' }}>
                    {formatCurrency(analytics.totalSpendCLP, 'CLP')}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', lineHeight: 1.35 }}>
                    {channelFilter === 'all' ? (
                      <>
                        💳 {formatCurrency(analytics.spendCardCLP)} · 🏦 {formatCurrency(analytics.spendCashCLP)}
                        {analytics.spendCardUSD_Orig > 0 && ` · 🌎 ${formatCurrency(analytics.spendCardUSD_Orig, 'USD')} (${formatCurrency(analytics.spendCardUSD_CLP)})`}
                      </>
                    ) : (
                      <span>Filtro activo: {channelFilter === 'credit_card_clp' ? 'Tarjeta CLP' : channelFilter === 'credit_card_usd' ? `Tarjeta USD (TC $${usdRate})` : 'Efectivo y Cuentas'}</span>
                    )}
                    {analytics.unexecutedRecurringCLP > 0 && (
                      <div style={{ color: 'var(--color-warning)', fontWeight: 600, marginTop: '2px' }}>
                        + {formatCurrency(analytics.unexecutedRecurringCLP)} en recurrentes pendientes
                      </div>
                    )}
                  </div>
                </div>

                {/* KPI 2: Salud Presupuestaria */}
                <div
                  className="card"
                  style={{
                    padding: '14px 16px',
                    borderLeft: `4px solid ${analytics.budgetVarianceCLP >= 0 ? 'var(--color-success)' : 'var(--color-danger)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      EJECUCIÓN DE PRESUPUESTO
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        color: analytics.budgetExecutionPct > 100 ? 'var(--color-danger)' : analytics.budgetExecutionPct > 90 ? 'var(--color-warning)' : 'var(--color-success)',
                      }}
                    >
                      {analytics.totalBudgetCLP > 0
                        ? (analytics.budgetExecutionPct > 100
                            ? `+${Math.round(analytics.budgetExecutionPct - 100)}% sobre ppto`
                            : `${analytics.budgetExecutionPct.toFixed(0)}% del ppto`)
                        : 'Sin Ppto'}
                    </span>
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: analytics.budgetVarianceCLP >= 0 ? 'var(--color-success)' : 'var(--color-danger)', fontVariantNumeric: 'tabular-nums' }}>
                    {analytics.totalBudgetCLP > 0
                      ? (analytics.budgetVarianceCLP >= 0
                          ? `${formatCurrency(analytics.budgetVarianceCLP)} disponible`
                          : `⚠️ ${formatCurrency(Math.abs(analytics.budgetVarianceCLP))} excedido`)
                      : '—'}
                  </div>
                  <div>
                    <div className="budget-bar-bg" style={{ height: '6px', marginBottom: '4px' }}>
                      <div
                        className="budget-bar-fill"
                        style={{
                          width: `${Math.min(100, analytics.budgetExecutionPct)}%`,
                          backgroundColor: analytics.budgetExecutionPct > 100 ? 'var(--color-danger)' : analytics.budgetExecutionPct > 90 ? 'var(--color-warning)' : 'var(--color-success)',
                        }}
                      />
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>Ppto: {formatCurrency(analytics.totalBudgetCLP)}</span>
                      {analytics.outOfBudgetCLP > 0 && (
                        <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>
                          NO PPTO: {formatCurrency(analytics.outOfBudgetCLP)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* KPI 3: Rigidez Financiera (Fijos/Cuotas vs Variables) */}
                <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #6366f1', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      ESTRUCTURA FIJOS vs VARIABLES
                    </span>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#6366f1' }}>
                      {analytics.fixedPct.toFixed(0)}% Fijo · {analytics.variablePct.toFixed(0)}% Var.
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '0.64rem', color: 'var(--color-text-secondary)' }}>Fijos / Cuotas</div>
                      <div style={{ fontSize: '1rem', fontWeight: 700, color: '#6366f1', fontVariantNumeric: 'tabular-nums' }}>
                        {formatCurrency(analytics.fixedSpendCLP)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.64rem', color: 'var(--color-text-secondary)' }}>Consumo Variable</div>
                      <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--color-accent)', fontVariantNumeric: 'tabular-nums' }}>
                        {formatCurrency(analytics.variableSpendCLP)}
                      </div>
                    </div>
                  </div>
                  <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--bg-tertiary)', overflow: 'hidden', display: 'flex' }}>
                    <div style={{ width: `${analytics.fixedPct}%`, backgroundColor: '#6366f1' }} />
                    <div style={{ width: `${analytics.variablePct}%`, backgroundColor: 'var(--color-accent)' }} />
                  </div>
                </div>

                {/* KPI 4: Ratio Gasto / Ingreso & Ritmo Variable */}
                <div
                  className="card"
                  style={{
                    padding: '14px 16px',
                    borderLeft: `4px solid ${analytics.netCashFlowCLP >= 0 ? 'var(--color-accent)' : 'var(--color-danger)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      FLUJO vs INGRESOS & RITMO
                    </span>
                    {analytics.totalIncomeCLP > 0 && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          color: analytics.incomeConsumedPct > 100 ? 'var(--color-danger)' : 'var(--color-success)',
                        }}
                      >
                        {analytics.incomeConsumedPct > 100
                          ? `+${Math.round(analytics.incomeConsumedPct - 100)}% por encima del ingreso`
                          : `${analytics.incomeConsumedPct.toFixed(0)}% del ingreso`}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: analytics.netCashFlowCLP >= 0 ? 'var(--color-success)' : 'var(--color-danger)', fontVariantNumeric: 'tabular-nums' }}>
                    {analytics.totalIncomeCLP > 0
                      ? `${analytics.netCashFlowCLP >= 0 ? '+' : ''}${formatCurrency(analytics.netCashFlowCLP)} flujo neto`
                      : `${formatCurrency(analytics.dailyVariableRate)} / día var.`}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
                    <span>Ritmo variable: <b>{formatCurrency(analytics.dailyVariableRate)}/día</b></span>
                    <span>Ingreso: <b>{formatCurrency(analytics.totalIncomeCLP)}</b></span>
                  </div>
                </div>
              </div>

              {/* ── BLOCK 2: CATEGORY PERFORMANCE MATRIX ───────────────────── */}
              <div className="excel-section card" style={{ padding: '16px', marginBottom: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px', borderBottom: '2px solid var(--color-border)', paddingBottom: '8px', marginBottom: '10px' }}>
                  <div>
                    <h3 className="excel-section-title" style={{ borderBottom: 'none', margin: 0, padding: 0 }}>
                      INDICADORES POR CATEGORÍA ({selectedMonthLabel.toUpperCase()})
                    </h3>
                    <span style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>
                      Toca cualquier categoría para desplegar sus conceptos y movimientos
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', fontWeight: 600 }}>Ordenar:</span>
                    {[
                      { id: 'spend', label: 'Mayor Gasto' },
                      { id: 'variance', label: 'Mayor Desvío Ppto' },
                      { id: 'mom', label: `Mayor Alza vs ${prevMonthLabel}` },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setCatSortBy(opt.id)}
                        className="section-action-btn"
                        style={{
                          backgroundColor: catSortBy === opt.id ? 'var(--color-accent)' : 'var(--bg-tertiary)',
                          color: catSortBy === opt.id ? 'white' : 'var(--color-text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="excel-table">
                    <thead>
                      <tr>
                        <th>Categoría / Frecuencia</th>
                        <th className="excel-amount">Gasto & % Total</th>
                        <th className="excel-amount">Presupuesto & Estado</th>
                        <th className="excel-amount">vs {MONTH_NAMES_FULL[prevMonthIndex]}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.categoryRows.map(row => {
                        const isExpanded = expandedCategory === row.category
                        const isOverBudget = row.budgetCLP > 0 && row.spendCLP - row.catOutOfBudgetCLP > row.budgetCLP
                        return (
                          <FragmentRow
                            key={row.category}
                            row={row}
                            isExpanded={isExpanded}
                            isOverBudget={isOverBudget}
                            prevMonthLabel={prevMonthLabel}
                            onToggleExpand={() => setExpandedCategory(isExpanded ? null : row.category)}
                            onTogglePaid={handleTogglePaid}
                            onEdit={handleEdit}
                            onDelete={handleDelete}
                            getPaymentMethodLabel={getPaymentMethodLabel}
                            onFilterInLedger={(cat) => {
                              setSelectedCategory(cat)
                              setViewMode('ledger')
                            }}
                          />
                        )
                      })}
                      {analytics.categoryRows.length === 0 && (
                        <tr>
                          <td colSpan={4} className="text-secondary text-center py-4">
                            No hay gastos registrados en este período.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr style={{ backgroundColor: 'var(--bg-tertiary)', borderTop: '2px solid var(--color-border)', borderBottom: '2px solid var(--color-border)' }}>
                        <td style={{ fontWeight: 700 }}>
                          TOTAL CONSOLIDADO ({analytics.categoryRows.reduce((s, r) => s + r.txCount, 0)} movs)
                        </td>
                        <td className="excel-amount" style={{ fontWeight: 700 }}>
                          {formatCurrency(analytics.totalSpendCLP)}
                        </td>
                        <td
                          className="excel-amount"
                          style={{
                            fontWeight: 700,
                            color: analytics.totalBudgetCLP > 0
                              ? (analytics.budgetVarianceCLP < 0 ? 'var(--color-danger)' : 'var(--color-success)')
                              : 'var(--color-text-tertiary)',
                          }}
                        >
                          {analytics.totalBudgetCLP > 0
                            ? `${analytics.budgetVarianceCLP < 0 ? '⚠️ ' : ''}${formatCurrency(analytics.totalBudgetCLP)}`
                            : '—'}
                        </td>
                        <td
                          className="excel-amount"
                          style={{
                            fontWeight: 700,
                            color: analytics.momTotalDiff > 0 ? 'var(--color-danger)' : 'var(--color-success)',
                          }}
                        >
                          {analytics.prev1SpendCLP > 0
                            ? `${analytics.momTotalDiff > 0 ? '▲ +' : '▼ '}${formatCurrency(analytics.momTotalDiff)}`
                            : '—'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* ── BLOCK 3: GASTOS HORMIGA (CONCEPTOS REPETIDOS) & RADIOGRAFÍA CUOTAS/CANALES ── */}
              <div className="excel-grid" style={{ gap: '16px' }}>

                {/* Left: Detector de Gastos Hormiga / Top Conceptos */}
                <div className="excel-section card" style={{ padding: '16px', marginBottom: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '2px solid var(--color-border)', paddingBottom: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
                    <div>
                      <h3 className="excel-section-title" style={{ borderBottom: 'none', margin: 0, padding: 0 }}>
                        TOP CONCEPTOS REPETIDOS ("GASTOS HORMIGA")
                      </h3>
                      <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
                        Agrupación automática por concepto (ej. comida, uber, combustible, varios)
                      </span>
                    </div>
                    <div style={{ display: 'inline-flex', backgroundColor: 'var(--bg-tertiary)', padding: '2px', borderRadius: '8px', gap: '2px' }}>
                      <button
                        onClick={() => setConceptMode('variables')}
                        className="section-action-btn"
                        style={{
                          backgroundColor: conceptMode === 'variables' ? 'var(--bg-secondary)' : 'transparent',
                          color: conceptMode === 'variables' ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                        }}
                      >
                        Solo Variables
                      </button>
                      <button
                        onClick={() => setConceptMode('all')}
                        className="section-action-btn"
                        style={{
                          backgroundColor: conceptMode === 'all' ? 'var(--bg-secondary)' : 'transparent',
                          color: conceptMode === 'all' ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                        }}
                      >
                        Todos
                      </button>
                    </div>
                  </div>

                  <table className="excel-table">
                    <thead>
                      <tr>
                        <th>Concepto</th>
                        <th style={{ textAlign: 'center' }}>Frec.</th>
                        <th className="excel-amount">Total & Ticket Prom.</th>
                        <th className="excel-amount">vs {prevMonthLabel}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.topConcepts.map(c => (
                        <tr
                          key={c.norm}
                          onClick={() => {
                            setSearchQuery(c.display)
                            setViewMode('ledger')
                          }}
                          style={{ cursor: 'pointer' }}
                          title="Clic para filtrar todos los movimientos de este concepto"
                        >
                          <td>
                            <div style={{ fontWeight: 700, color: 'var(--color-accent)', textTransform: 'capitalize' }}>
                              {c.display}
                            </div>
                            <span style={{ fontSize: '0.65rem', color: 'var(--color-text-secondary)' }}>
                              {c.category}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 700 }}>
                            <span className="badge" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--color-text)' }}>
                              {c.count}x
                            </span>
                          </td>
                          <td className="excel-amount">
                            <div style={{ fontWeight: 700, color: 'var(--color-danger)' }}>
                              {formatCurrency(c.totalCLP)}
                            </div>
                            <div style={{ fontSize: '0.65rem', color: 'var(--color-text-secondary)' }}>
                              Prom: {formatCurrency(c.avgTicket)}
                            </div>
                          </td>
                          <td className="excel-amount">
                            {c.prevCLP > 0 ? (
                              <div>
                                <span
                                  style={{
                                    fontWeight: 700,
                                    color: c.diffCLP > 0 ? 'var(--color-danger)' : 'var(--color-success)',
                                  }}
                                >
                                  {c.diffCLP > 0 ? '▲ +' : '▼ '}
                                  {formatCurrency(c.diffCLP)}
                                </span>
                                <div style={{ fontSize: '0.64rem', color: 'var(--color-text-secondary)' }}>
                                  {prevMonthLabel}: {formatCurrency(c.prevCLP)} ({c.prevCount}x)
                                </div>
                              </div>
                            ) : (
                              <span style={{ fontSize: '0.68rem', color: 'var(--color-text-tertiary)' }}>
                                Nuevo este mes
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {analytics.topConcepts.length === 0 && (
                        <tr>
                          <td colSpan={4} className="text-secondary text-center py-3">
                            Sin conceptos registrados en este filtro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Right: Termómetro de Cuotas Activas & Resumen por Canal */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                  {/* Resumen por Medio de Pago */}
                  <div className="excel-section card" style={{ padding: '16px', marginBottom: 0 }}>
                    <div style={{ borderBottom: '2px solid var(--color-border)', paddingBottom: '6px', marginBottom: '10px' }}>
                      <h3 className="excel-section-title" style={{ borderBottom: 'none', margin: 0, padding: 0 }}>
                        DISTRIBUCIÓN POR MEDIO DE PAGO
                      </h3>
                    </div>
                    <div className="excel-summary-box" style={{ marginTop: 0 }}>
                      {[
                        { label: '💳 Tarjeta de Crédito CLP', val: analytics.spendCardCLP, color: 'var(--color-danger)' },
                        { label: `🌎 Tarjeta de Crédito USD (${formatCurrency(analytics.spendCardUSD_Orig, 'USD')})`, val: analytics.spendCardUSD_CLP, color: '#3b82f6' },
                        { label: '🏦 Efectivo y Cuentas Bancarias', val: analytics.spendCashCLP, color: 'var(--color-success)' },
                      ].map(item => {
                        const totalAll = analytics.spendCardCLP + analytics.spendCardUSD_CLP + analytics.spendCashCLP
                        const pct = totalAll > 0 ? (item.val / totalAll) * 100 : 0
                        return (
                          <div key={item.label} style={{ padding: '4px 0' }}>
                            <div className="excel-summary-row">
                              <span style={{ color: 'var(--color-text)', fontWeight: 600 }}>{item.label}</span>
                              <span>
                                {formatCurrency(item.val)} <small style={{ color: 'var(--color-text-secondary)' }}>({pct.toFixed(0)}%)</small>
                              </span>
                            </div>
                            <div className="budget-bar-bg" style={{ height: '5px', marginTop: '3px' }}>
                              <div className="budget-bar-fill" style={{ width: `${pct}%`, backgroundColor: item.color }} />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Termómetro de Cuotas Activas */}
                  <div className="excel-section card" style={{ padding: '16px', marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid var(--color-border)', paddingBottom: '6px', marginBottom: '10px' }}>
                      <div>
                        <h3 className="excel-section-title" style={{ borderBottom: 'none', margin: 0, padding: 0 }}>
                          TERMÓMETRO DE CUOTAS ACTIVAS
                        </h3>
                        <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
                          Carga mensual y liberación de flujo futuro
                        </span>
                      </div>
                      {analytics.freeingSoonCLP > 0 && (
                        <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>
                          🎉 Libera {formatCurrency(analytics.freeingSoonCLP)}/mes pronto
                        </span>
                      )}
                    </div>

                    <table className="excel-table">
                      <thead>
                        <tr>
                          <th>Compra</th>
                          <th style={{ textAlign: 'center' }}>Progreso</th>
                          <th className="excel-amount">Cuota Mes</th>
                          <th className="excel-amount">Saldo Futuro</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.activeInstallments.map(inst => (
                          <tr key={inst.id}>
                            <td style={{ fontWeight: 600 }}>{inst.description}</td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                style={{
                                  fontSize: '0.66rem',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: inst.remainingAfterThis === 0 ? 'var(--color-success)' : inst.remainingAfterThis === 1 ? 'var(--color-warning)' : 'var(--color-text-tertiary)',
                                  color: 'white',
                                }}
                              >
                                {inst.elapsed}/{inst.totalMonths}
                              </span>
                            </td>
                            <td className="excel-amount" style={{ color: 'var(--color-danger)', fontWeight: 600 }}>
                              {formatCurrency(inst.quotaCLP)}
                            </td>
                            <td className="excel-amount" style={{ color: 'var(--color-text-secondary)' }}>
                              {inst.remainingAfterThis > 0
                                ? `${formatCurrency(inst.futureCommitment)} (${inst.remainingAfterThis} rest.)`
                                : '✅ Última cuota'}
                            </td>
                          </tr>
                        ))}
                        {analytics.activeInstallments.length === 0 && (
                          <tr>
                            <td colSpan={4} className="text-secondary text-center py-3">
                              No hay compras en cuotas activas en este mes.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>

                    {analytics.activeInstallments.length > 0 && (
                      <div className="excel-summary-box">
                        <div className="excel-summary-row">
                          <span>CARGA MENSUAL EN CUOTAS</span>
                          <span className="text-danger">{formatCurrency(analytics.totalMonthlyCuotasCLP)} / mes</span>
                        </div>
                        <div className="excel-summary-row row-strong">
                          <span>COMPROMISO FUTURO RESTANTE</span>
                          <span>{formatCurrency(analytics.totalFutureCuotasCLP)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* ── BLOCK 4: MULTI-MONTH HISTORICAL EVOLUTION MATRIX (JUN -> NOV) ── */}
              <div className="excel-section card" style={{ padding: '16px', marginBottom: '24px' }}>
                <div style={{ borderBottom: '2px solid var(--color-border)', paddingBottom: '6px', marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <h3 className="excel-section-title" style={{ borderBottom: 'none', margin: 0, padding: 0 }}>
                      HISTORIAL COMPARATIVO MES A MES ({analytics.historyMonths[0]?.shortLabel?.toUpperCase()} – {analytics.historyMonths[analytics.historyMonths.length - 1]?.shortLabel?.toUpperCase()})
                    </h3>
                    <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
                      Mapa de calor: <span style={{ color: 'var(--color-danger)', fontWeight: 600 }}>rojo</span> cuando supera en &gt;25% su promedio mensual · <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>verde</span> cuando está &gt;25% bajo su promedio
                    </span>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table className="excel-table">
                    <thead>
                      <tr>
                        <th>Categoría</th>
                        {analytics.historyMonths.map(hm => (
                          <th
                            key={hm.monthStr}
                            className="excel-amount"
                            style={{
                              color: hm.monthStr === selectedMonth ? 'var(--color-accent)' : undefined,
                              fontWeight: hm.monthStr === selectedMonth ? 800 : 600,
                            }}
                          >
                            {hm.shortLabel}
                          </th>
                        ))}
                        <th className="excel-amount">Promedio</th>
                        <th style={{ textAlign: 'center' }}>Tendencia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.historyCategoryRows.map(hRow => (
                        <tr key={hRow.category}>
                          <td style={{ fontWeight: 600, color: 'var(--color-accent)' }}>
                            {hRow.category}
                          </td>
                          {hRow.monthlyValues.map((val, idx) => {
                            const isHigh = hRow.avgMonthly > 0 && val > hRow.avgMonthly * 1.25 && (val - hRow.avgMonthly) > 15000
                            const isLow = hRow.avgMonthly > 0 && val > 0 && val < hRow.avgMonthly * 0.75
                            return (
                              <td
                                key={analytics.historyMonths[idx].monthStr}
                                className="excel-amount"
                                style={{
                                  backgroundColor: isHigh
                                    ? 'rgba(239, 68, 68, 0.1)'
                                    : isLow
                                    ? 'rgba(16, 185, 129, 0.1)'
                                    : undefined,
                                  color: val === 0
                                    ? 'var(--color-text-tertiary)'
                                    : isHigh
                                    ? 'var(--color-danger)'
                                    : isLow
                                    ? 'var(--color-success)'
                                    : 'var(--color-text)',
                                  fontWeight: isHigh || analytics.historyMonths[idx].monthStr === selectedMonth ? 700 : 500,
                                }}
                              >
                                {val > 0 ? formatCurrency(val) : '—'}
                              </td>
                            )
                          })}
                          <td className="excel-amount" style={{ fontWeight: 700, color: 'var(--color-text-secondary)' }}>
                            {formatCurrency(hRow.avgMonthly)}
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {hRow.trend === 'up' && (
                              <span style={{ color: 'var(--color-danger)', fontWeight: 700, fontSize: '0.72rem' }}>
                                📈 +{hRow.trendPct.toFixed(0)}%
                              </span>
                            )}
                            {hRow.trend === 'down' && (
                              <span style={{ color: 'var(--color-success)', fontWeight: 700, fontSize: '0.72rem' }}>
                                📉 {hRow.trendPct.toFixed(0)}%
                              </span>
                            )}
                            {hRow.trend === 'stable' && (
                              <span style={{ color: 'var(--color-text-secondary)', fontWeight: 600, fontSize: '0.72rem' }}>
                                ➡️ Estable
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ backgroundColor: 'var(--bg-tertiary)', borderTop: '2px solid var(--color-border)' }}>
                        <td style={{ fontWeight: 700 }}>TOTAL GASTOS</td>
                        {analytics.historyMonthTotals.map(m => (
                          <td key={m.monthStr} className="excel-amount" style={{ fontWeight: 700, color: 'var(--color-danger)' }}>
                            {formatCurrency(m.spendM)}
                          </td>
                        ))}
                        <td className="excel-amount" style={{ fontWeight: 700 }}>
                          {formatCurrency(
                            analytics.historyMonthTotals.filter(m => m.spendM > 0).reduce((s, m) => s + m.spendM, 0) /
                              Math.max(1, analytics.historyMonthTotals.filter(m => m.spendM > 0).length)
                          )}
                        </td>
                        <td></td>
                      </tr>
                      <tr style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                        <td style={{ fontWeight: 700, color: 'var(--color-success)' }}>TOTAL INGRESOS</td>
                        {analytics.historyMonthTotals.map(m => (
                          <td key={m.monthStr} className="excel-amount" style={{ fontWeight: 700, color: 'var(--color-success)' }}>
                            {m.incM > 0 ? formatCurrency(m.incM) : '—'}
                          </td>
                        ))}
                        <td className="excel-amount" style={{ fontWeight: 700, color: 'var(--color-success)' }}>
                          {formatCurrency(
                            analytics.historyMonthTotals.filter(m => m.incM > 0).reduce((s, m) => s + m.incM, 0) /
                              Math.max(1, analytics.historyMonthTotals.filter(m => m.incM > 0).length)
                          )}
                        </td>
                        <td></td>
                      </tr>
                      <tr style={{ backgroundColor: 'var(--bg-tertiary)', borderBottom: '2px solid var(--color-border)' }}>
                        <td style={{ fontWeight: 800 }}>FLUJO NETO (AHORRO)</td>
                        {analytics.historyMonthTotals.map(m => (
                          <td
                            key={m.monthStr}
                            className="excel-amount"
                            style={{
                              fontWeight: 800,
                              color: m.netM >= 0 ? 'var(--color-success)' : 'var(--color-danger)',
                            }}
                          >
                            {m.incM > 0 || m.spendM > 0 ? formatCurrency(m.netM) : '—'}
                          </td>
                        ))}
                        <td></td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              VIEW 2: SÁBANA DE MOVIMIENTOS (RAW TRANSACTIONS LEDGER)
             ═══════════════════════════════════════════════════════════════════ */}
          {viewMode === 'ledger' && (
            <>
              {/* Advanced Filters Panel */}
              <div className="card mb-4" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
                  <div className="form-field" style={{ margin: 0, flex: 2, minWidth: '180px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Buscar por nombre (Concepto)</label>
                    <input
                      type="text"
                      placeholder="Ej. comida, uber, salida..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="input"
                      style={{ padding: '8px' }}
                    />
                  </div>
                  <div className="form-field" style={{ margin: 0, flex: 1, minWidth: '120px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Categoría</label>
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="select"
                      style={{ padding: '8px' }}
                    >
                      <option value="">Todas</option>
                      {[...categories].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })).map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field" style={{ margin: 0, flex: 1, minWidth: '120px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Método</label>
                    <select
                      value={selectedMethod}
                      onChange={(e) => setSelectedMethod(e.target.value)}
                      className="select"
                      style={{ padding: '8px' }}
                    >
                      <option value="">Todos</option>
                      <optgroup label="Cuentas Bancarias / Efectivo">
                        {accounts.map(acc => (
                          <option key={`filter-${acc.id}`} value={acc.id}>{acc.name}</option>
                        ))}
                        {accounts.length === 0 && <option value="cash">Efectivo</option>}
                      </optgroup>
                      <optgroup label="Tarjetas de Crédito">
                        <option value="credit_card_clp">Tarjeta CLP</option>
                        <option value="credit_card_usd">Tarjeta USD</option>
                      </optgroup>
                    </select>
                  </div>
                  <div className="form-field" style={{ margin: 0, flex: 1, minWidth: '110px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Estado</label>
                    <select
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                      className="select"
                      style={{ padding: '8px' }}
                    >
                      <option value="">Todos</option>
                      <option value="pending">Pendiente</option>
                      <option value="executed">Ejecutado</option>
                      <option value="paid">Pagado</option>
                    </select>
                  </div>
                  <div className="form-field" style={{ margin: 0, flex: 1, minWidth: '110px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '4px' }}>Tipo</label>
                    <select
                      value={selectedRecurring}
                      onChange={(e) => setSelectedRecurring(e.target.value)}
                      className="select"
                      style={{ padding: '8px' }}
                    >
                      <option value="">Todos</option>
                      <option value="recurring">Recurrente</option>
                      <option value="non_recurring">Único</option>
                    </select>
                  </div>
                  <button
                    onClick={handleClearFilters}
                    className="btn btn-secondary"
                    style={{ padding: '8px 14px', fontSize: '0.78rem', height: '38px' }}
                  >
                    Limpiar Filtros
                  </button>
                </div>
              </div>

              {/* Expenses Table */}
              <div className="excel-section card mb-6" style={{ overflowX: 'auto', padding: '16px' }}>
                <table className="excel-table">
                  <thead>
                    <tr>
                      <th>Concepto</th>
                      <th>Categoría</th>
                      <th style={{ textAlign: 'center', width: '80px' }}>Recurrente</th>
                      <th className="excel-amount">Monto</th>
                      <th>Método</th>
                      <th>Fecha</th>
                      <th className="col-status" style={{ textAlign: 'center', width: '90px' }}>Estado</th>
                      <th style={{ textAlign: 'center', width: '70px' }}>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTxs.map(tx => {
                      const datePart = tx.date || (tx.createdAt ? tx.createdAt.split('T')[0] : '')
                      return (
                        <tr key={tx.id}>
                          <td style={{ fontWeight: 600 }}>{tx.description}</td>
                          <td>
                            <span style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                              {tx.category}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {tx.isRecurring ? (
                              <span className="badge badge-success" style={{ fontSize: '0.68rem' }}>
                                🔁 Sí
                              </span>
                            ) : (
                              <span style={{ color: 'var(--color-text-tertiary)' }}>No</span>
                            )}
                          </td>
                          <td className="excel-amount" style={{ color: tx.isPaid ? 'inherit' : 'var(--color-danger)' }}>
                            {formatCurrency(tx.amount, tx.currency)}
                          </td>
                          <td>
                            <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.75rem' }}>
                              {getPaymentMethodLabel(tx.paymentMethod)}
                            </span>
                          </td>
                          <td style={{ color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {datePart}
                          </td>
                          <td className="col-status" style={{ textAlign: 'center' }}>
                            <button
                              onClick={() => handleTogglePaid(tx)}
                              className={`badge status-badge-btn badge-${tx.isPaid ? 'success' : tx.isExecuted ? 'info' : 'warning'}`}
                              title="Alternar: Pendiente ➔ Ejecutado ➔ Pagado"
                            >
                              {tx.isPaid ? 'Pagado' : tx.isExecuted ? 'Ejecutado' : 'Pendiente'}
                            </button>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
                              <button
                                onClick={() => handleEdit(tx)}
                                className="text-secondary"
                                style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                                title="Editar"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                </svg>
                              </button>
                              <button
                                onClick={() => handleDelete(tx.id)}
                                className="text-danger"
                                style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                                title="Eliminar"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6"></polyline>
                                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                  <line x1="10" y1="11" x2="10" y2="17"></line>
                                  <line x1="14" y1="11" x2="14" y2="17"></line>
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {filteredTxs.length === 0 && (
                      <tr>
                        <td colSpan={8} className="text-secondary text-center py-4">
                          No hay gastos registrados que coincidan con los filtros.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Floating Action Button */}
      <button
        onClick={handleAddNew}
        className="btn-fab"
        aria-label="Agregar Gasto"
        style={{ cursor: 'pointer' }}
      >
        +
      </button>

      {/* Transaction Modal Dialog */}
      <BulkTransactionModal
        isOpen={isModalOpen}
        onClose={handleModalClose}
        onAdd={handleItemChanged}
        initialItem={editingItem}
      />
    </>
  )
}

// ─── Sub-component: Expandable Category Row in Performance Matrix ───────────
function FragmentRow({
  row,
  isExpanded,
  isOverBudget,
  prevMonthLabel,
  onToggleExpand,
  onTogglePaid,
  onEdit,
  onDelete,
  getPaymentMethodLabel,
  onFilterInLedger,
}) {
  return (
    <>
      <tr
        onClick={onToggleExpand}
        style={{
          cursor: 'pointer',
          backgroundColor: isExpanded ? 'var(--bg-tertiary)' : undefined,
        }}
      >
        {/* Col 1: Category + Metadata */}
        <td>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
              {isExpanded ? '▾' : '▸'}
            </span>
            <span style={{ fontWeight: 700, color: 'var(--color-accent)' }}>
              {row.category}
            </span>
            {row.cuotaBadges.map(cb => (
              <span
                key={cb.id}
                style={{
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: '999px',
                  backgroundColor: cb.done ? 'var(--color-success)' : cb.cuotaNum >= cb.totalMonths - 1 ? 'var(--color-warning)' : 'var(--color-text-tertiary)',
                  color: 'white',
                }}
              >
                {cb.cuotaNum}/{cb.totalMonths}
              </span>
            ))}
          </div>
          <div style={{ fontSize: '0.65rem', color: 'var(--color-text-secondary)', marginTop: '2px', paddingLeft: '14px' }}>
            {row.txCount} {row.txCount === 1 ? 'mov' : 'movs'}
            {row.txCount > 1 && ` · Prom: ${formatCurrency(row.avgTicket)}`}
            {row.pendingRecCLP > 0 && (
              <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>
                {' '}· +{formatCurrency(row.pendingRecCLP)} pend.
              </span>
            )}
          </div>
        </td>

        {/* Col 2: Spend CLP Eq. & % Share */}
        <td className="excel-amount">
          <div style={{ fontWeight: 700, color: row.spendCLP > 0 ? 'var(--color-danger)' : 'var(--color-text-tertiary)' }}>
            {formatCurrency(row.spendCLP)}
          </div>
          <div style={{ fontSize: '0.65rem', color: 'var(--color-text-secondary)' }}>
            {row.sharePct.toFixed(1)}% del total
            {row.spendUSDOrig > 0 && ` · (${formatCurrency(row.spendUSDOrig, 'USD')})`}
          </div>
        </td>

        {/* Col 3: Budget & Progress Bar */}
        <td className="excel-amount">
          {row.budgetCLP > 0 ? (
            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', width: '100%', maxWidth: '140px' }}>
              <span
                style={{
                  fontWeight: 700,
                  color: isOverBudget ? 'var(--color-danger)' : 'var(--color-success)',
                }}
              >
                {isOverBudget ? '⚠️ ' : ''}{formatCurrency(row.budgetCLP)}
              </span>
              <div className="budget-bar-bg" style={{ height: '5px', width: '100%', marginTop: '3px', marginBottom: '2px' }}>
                <div
                  className="budget-bar-fill"
                  style={{
                    width: `${Math.min(100, row.budgetPct || 0)}%`,
                    backgroundColor: isOverBudget ? 'var(--color-danger)' : (row.budgetPct || 0) > 90 ? 'var(--color-warning)' : 'var(--color-success)',
                  }}
                />
              </div>
              <span style={{ fontSize: '0.64rem', color: isOverBudget ? 'var(--color-danger)' : 'var(--color-text-secondary)' }}>
                {row.budgetDiff >= 0
                  ? `Disp: ${formatCurrency(row.budgetDiff)}`
                  : `Exceso: ${formatCurrency(Math.abs(row.budgetDiff))}`}
              </span>
            </div>
          ) : (
            <span style={{ color: 'var(--color-text-tertiary)', fontSize: '0.72rem' }}>Sin ppto</span>
          )}
        </td>

        {/* Col 4: vs Mes Anterior */}
        <td className="excel-amount">
          {row.p1CLP > 0 ? (
            <div>
              <span
                style={{
                  fontWeight: 700,
                  color: row.momDiff > 0 ? 'var(--color-danger)' : row.momDiff < 0 ? 'var(--color-success)' : 'var(--color-text-secondary)',
                }}
              >
                {row.momDiff === 0
                  ? 'Igual ($0)'
                  : `${row.momDiff > 0 ? '▲ +' : '▼ '}${row.momPct.toFixed(0)}% (${row.momDiff > 0 ? '+' : ''}${formatCurrency(row.momDiff)})`}
              </span>
              <div style={{ fontSize: '0.64rem', color: 'var(--color-text-secondary)' }}>
                {prevMonthLabel}: {formatCurrency(row.p1CLP)}
              </div>
            </div>
          ) : (
            <div>
              <span style={{ fontSize: '0.68rem', color: 'var(--color-text-tertiary)' }}>
                {row.spendCLP > 0 ? `Sin gasto en ${prevMonthLabel}` : '—'}
              </span>
            </div>
          )}
        </td>
      </tr>

      {/* Expanded Inline Drill-Down */}
      {isExpanded && (
        <tr>
          <td colSpan={4} style={{ backgroundColor: 'var(--bg-primary)', padding: '10px 12px' }}>
            {/* Top Concepts Sub-summary Pills */}
            {row.topConceptsInCat.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px', alignItems: 'center' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-secondary)' }}>
                  Resumen por concepto:
                </span>
                {row.topConceptsInCat.map(c => (
                  <span
                    key={c.label}
                    style={{
                      fontSize: '0.68rem',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--color-border)',
                      fontWeight: 600,
                    }}
                  >
                    {c.label}: <b style={{ color: 'var(--color-danger)' }}>{formatCurrency(c.totalCLP)}</b> ({c.count}x)
                  </span>
                ))}
              </div>
            )}

            {/* Individual Transactions inside this Category */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {row.transactions.map(tx => (
                <div
                  key={tx.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 10px',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    gap: '8px',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span>{tx.description}</span>
                      {tx.isRecurring && (
                        <span style={{ fontSize: '0.6rem', padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(99, 102, 241, 0.12)', color: '#6366f1', fontWeight: 700 }}>
                          Recurrente
                        </span>
                      )}
                      {tx.isOutOfBudget && (
                        <span style={{ fontSize: '0.6rem', padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(245, 158, 11, 0.15)', color: 'var(--color-warning)', fontWeight: 700 }}>
                          NO PPTO
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.65rem', color: 'var(--color-text-secondary)' }}>
                      {tx.date} · {getPaymentMethodLabel(tx.paymentMethod)}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <span className="excel-amount" style={{ fontWeight: 700, color: tx.isPaid ? 'var(--color-success)' : 'var(--color-danger)' }}>
                      {formatCurrency(tx.amount, tx.currency)}
                    </span>
                    <button
                      onClick={(e) => { e.stopPropagation(); onTogglePaid(tx) }}
                      className={`badge status-badge-btn badge-${tx.isPaid ? 'success' : tx.isExecuted ? 'info' : 'warning'}`}
                    >
                      {tx.isPaid ? 'Pagado' : tx.isExecuted ? 'Ejecutado' : 'Pendiente'}
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); onEdit(tx) }}
                      className="text-secondary"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex' }}
                      title="Editar"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                      </svg>
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); onDelete(tx.id) }}
                      className="text-danger"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex' }}
                      title="Eliminar"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '8px', textAlign: 'right' }}>
              <button
                onClick={(e) => { e.stopPropagation(); onFilterInLedger(row.category) }}
                className="section-action-btn section-action-btn-accent"
              >
                Ver {row.category} en Sábana Completa →
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
