import Deck from './Deck.js'
import HandEvaluator from './HandEvaluator.js'

const SMALL_BLIND = 2
const BIG_BLIND = 4
const STARTING_CHIPS = 400
const TURN_TIMEOUT = 30000

const PHASES = ['WAITING', 'PREFLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN']

export default class GameRoom {
  constructor(roomId) {
    this.roomId = roomId
    this.phase = 'WAITING'
    this.players = []
    this.communityCards = []
    this.pot = 0
    this.pots = [] // [{ amount, eligiblePlayers? }] - side pot 系统
    this.currentBet = 0
    this.minRaiseIncrement = BIG_BLIND
    this.currentPlayerIndex = 0
    this.dealer = 0
    this.bigBlindIndex = -1
    this.deck = null
    this.turnTimer = null
    this.lastAggressor = -1 // 最后一个加注的玩家索引
    this.onStateChange = null // 回调：状态变更时通知外部
    this.outTimers = new Map() // playerId -> timeoutId，out 玩家 20s 超时自动踢出
    this.outTimerStarts = new Map() // playerId -> startTimestamp，用于断线重连时计算剩余时间
    this.onOutTimeout = null // (playerId) => {}，由 index.js 注入，触发真正的移除和广播
    this.onOutStart = null // (playerId, seconds) => {}，由 index.js 注入，通知客户端倒计时开始
    this.leaderboard = [] // { id, name, currentChips, totalChange } 积分榜
  }

  // 开始 out 玩家 20s 超时计时器
  _startOutTimer(playerId) {
    this._cancelOutTimer(playerId)
    const SECONDS = 20
    this.outTimerStarts.set(playerId, Date.now())
    const timer = setTimeout(() => {
      this.outTimers.delete(playerId)
      this.outTimerStarts.delete(playerId)
      // 只有 WAITING 阶段的 out 玩家才需要被踢；游戏已开始则忽略
      if (this.phase !== 'WAITING') return
      if (this.onOutTimeout) this.onOutTimeout(playerId)
    }, SECONDS * 1000)
    this.outTimers.set(playerId, timer)
    timer.unref?.()
    if (this.onOutStart) this.onOutStart(playerId, SECONDS)
  }

  // 取消 out 玩家计时器（玩家补筹时调用）
  _cancelOutTimer(playerId) {
    const timer = this.outTimers.get(playerId)
    if (timer) {
      clearTimeout(timer)
      this.outTimers.delete(playerId)
      this.outTimerStarts.delete(playerId)
    }
  }

  addPlayer(id, name) {
    if (this.phase !== 'WAITING') throw new Error('游戏已开始，无法加入')
    if (this.players.length >= 9) throw new Error('房间已满')
    if (this.players.find(p => p.id === id)) return
    const isFirstPlayer = this.players.length === 0
    this.players.push({
      id, name,
      chips: STARTING_CHIPS,
      bet: 0,
      holeCards: [],
      status: 'waiting', // ready | waiting | active | folded | allin | out | disconnected
      isDealer: isFirstPlayer, // 第一个玩家为房主
    })
    if (isFirstPlayer) {
      this.dealer = 0
    }
  }

  removePlayer(id) {
    const playerIndex = this.players.findIndex(p => p.id === id)
    if (playerIndex === -1) return
    const wasDealer = this.players[playerIndex]?.isDealer

    this.players = this.players.filter(p => p.id !== id)

    // 调整 currentPlayerIndex：若移除位置在当前操作玩家之前，索引 -1
    if (playerIndex < this.currentPlayerIndex) {
      this.currentPlayerIndex -= 1
    }
    if (this.players.length > 0 && this.currentPlayerIndex >= this.players.length) {
      this.currentPlayerIndex = 0
    }

    // 如果被移除的是房主，将房主顺延给下一位玩家
    if (wasDealer && this.players.length > 0) {
      this.dealer = playerIndex % this.players.length
      this.players[this.dealer].isDealer = true
    } else if (playerIndex < this.dealer) {
      // 如果移除的玩家在当前庄家之前，调整庄家索引
      this.dealer = (this.dealer - 1 + this.players.length) % this.players.length
    }
  }

  setReady(playerId, ready) {
    const player = this.players.find(p => p.id === playerId)
    if (!player) return
    if (player.status !== 'ready' && player.status !== 'waiting') return
    player.status = ready ? 'ready' : 'waiting'
    this._notifyChange()
  }

  startGame() {
    if (this.players.length < 2) throw new Error('至少需要 2 名玩家')
    if (this.phase !== 'WAITING') throw new Error('游戏已在进行中')

    // 检查所有非房主玩家是否都已准备（房主无需按准备）；out 玩家不能跳过，必须等其补筹或离开
    const allReady = this.players.every(p => p.isDealer || p.status === 'ready')
    if (!allReady) throw new Error('还有人没准备')

    this.deck = new Deck().shuffle()
    this.communityCards = []
    this.pot = 0
    this.pots = [{ amount: 0 }]
    this.currentBet = BIG_BLIND
    this.minRaiseIncrement = BIG_BLIND
    this.lastAggressor = -1 // 重置

    // 重置玩家状态（'out' 玩家跳过，保持淘汰状态）
    this.players.forEach(p => {
      p.holeCards = []
      p.bet = 0
      p.hasActed = false // 本轮是否已行动
      p.isDealer = false
      if (p.status === 'out') return
      p.chipsBefore = p.chips // 记录本局开始时筹码，用于结算盈亏
      p.status = 'active'
    })

    // 检查参与本局的玩家数
    const activePlayers = this.players.filter(p => p.status !== 'out')
    if (activePlayers.length < 2) throw new Error('参与玩家不足 2 人')

    // 设置庄家（跳过 'out' 玩家）
    this.dealer = this.dealer % this.players.length
    while (this.players[this.dealer].status === 'out') {
      this.dealer = (this.dealer + 1) % this.players.length
    }
    this.players[this.dealer].isDealer = true

    // 发手牌（仅非 out 玩家）
    this.players.forEach(p => {
      if (p.status !== 'out') p.holeCards = this.deck.deal(2)
    })

    // 找下一个非 out 玩家的辅助函数
    const nextActive = (from) => {
      let idx = (from + 1) % this.players.length
      while (this.players[idx].status === 'out') {
        idx = (idx + 1) % this.players.length
      }
      return idx
    }

    // 收盲注
    const sbIndex = nextActive(this.dealer)
    const bbIndex = nextActive(sbIndex)
    this.bigBlindIndex = bbIndex
    this._postBlind(sbIndex, SMALL_BLIND)
    this._postBlind(bbIndex, BIG_BLIND)

    // preflop 第一个操作者是 bb 之后
    this.currentPlayerIndex = nextActive(bbIndex)
    this.phase = 'PREFLOP'

    this._notifyChange()
    this._startTurnTimer()
  }

  _postBlind(index, amount) {
    const player = this.players[index]
    const actual = Math.min(amount, player.chips)
    player.chips -= actual
    player.bet = actual
    this.pot += actual
    if (this.pots.length > 0) this.pots[0].amount += actual
    if (player.chips === 0) player.status = 'allin'
  }

  handleAction(playerId, action, amount = 0) {
    const player = this.players[this.currentPlayerIndex]
    if (player.id !== playerId) throw new Error('不是你的回合')
    if (player.status !== 'active') throw new Error('玩家状态不允许操作')

    player.hasActed = true // 标记已行动

    switch (action) {
      case 'fold':
        player.status = 'folded'
        break
      case 'check':
        if (this.currentBet > player.bet) throw new Error('当前有注，无法 check')
        break
      case 'call': {
        const toCall = Math.min(this.currentBet - player.bet, player.chips)
        player.chips -= toCall
        this.pot += toCall
        if (this.pots.length > 0) this.pots[0].amount += toCall
        player.bet += toCall
        if (player.chips === 0) player.status = 'allin'
        break
      }
      case 'raise': {
        const minRaiseAmount = this.currentBet + this.minRaiseIncrement
        // 只有筹码足够的情况下才验证最小加注额
        if (player.bet + player.chips >= minRaiseAmount && amount < minRaiseAmount) {
          throw new Error(`最小加注额为 ${minRaiseAmount}`)
        }
        if (amount <= this.currentBet) throw new Error('加注金额必须大于当前注')
        const prevCurrentBet = this.currentBet
        const toAdd = Math.min(amount - player.bet, player.chips)
        player.chips -= toAdd
        this.pot += toAdd
        if (this.pots.length > 0) this.pots[0].amount += toAdd
        player.bet += toAdd
        // ✅ 只有 player.bet 超过 currentBet 才更新，防止降低
        if (player.bet > this.currentBet) {
          this.currentBet = player.bet
          const raiseIncrement = this.currentBet - prevCurrentBet
          if (raiseIncrement >= this.minRaiseIncrement) {
            this.minRaiseIncrement = raiseIncrement
          }
          this.lastAggressor = this.currentPlayerIndex
          this.players.forEach(p => { if (p.status === 'active') p.hasActed = false })
          player.hasActed = true
        }
        if (player.chips === 0) player.status = 'allin'
        break
      }
      case 'allin': {
        // 有效投入上限：默认投入全部剩余筹码；若声明 amount，则最多投入 amount
        const opponents = this.players.filter(
          p => p.id !== player.id && (p.status === 'active' || p.status === 'allin')
        )
        const requestedAllIn = amount > 0 ? amount : player.chips
        const maxOpponentTotal = opponents.length > 0
          ? Math.max(...opponents.map(p => p.bet + p.chips))
          : player.bet + player.chips
        const effectiveTotal = Math.min(player.bet + requestedAllIn, maxOpponentTotal)
        const allInAmount = Math.max(0, effectiveTotal - player.bet)

        this.pot += allInAmount
        if (this.pots.length > 0) this.pots[0].amount += allInAmount
        player.bet += allInAmount
        player.chips -= allInAmount

        if (player.bet > this.currentBet) {
          this.currentBet = player.bet
          this.lastAggressor = this.currentPlayerIndex
          this.players.forEach(p => { if (p.status === 'active') p.hasActed = false })
          player.hasActed = true
        }
        player.status = 'allin'
        break
      }
      default:
        throw new Error('未知操作: ' + action)
    }

    this._advance()
  }

  _advance() {
    // 先将所有 disconnected 玩家自动 fold（断线宽限期内轮到该玩家时自动 fold）
    // 注：disconnected 状态由 index.js 的 disconnect 事件处理器负责设置
    this.players.forEach(p => {
      if (p.status === 'disconnected') p.status = 'folded'
    })

    // 检查是否只剩一人活跃（包含 allin 状态）
    const active = this.players.filter(p => p.status === 'active' || p.status === 'allin')
    const canAct = this.players.filter(p => p.status === 'active')

    // 无人可行动时先结算：全员弃牌/断线必须立刻结束，不能继续发牌
    if (active.length <= 1) {
      return this._endRound()
    }

    // 其余人全部 all-in 时没有可行动玩家，继续发完公共牌
    if (canAct.length === 0) {
      return this._nextPhase()
    }

    // 判断本轮是否下注结束（所有 active 玩家 bet 相同且都行动过）
    if (this._bettingRoundComplete()) {
      return this._nextPhase()
    }

    // 找下一个可操作玩家（用计数器防止死循环）
    let next = (this.currentPlayerIndex + 1) % this.players.length
    for (let i = 0; i < this.players.length; i++) {
      if (this.players[next]?.status === 'active') break
      next = (next + 1) % this.players.length
    }

    this.currentPlayerIndex = next
    this._notifyChange()
    this._startTurnTimer()
  }

  _bettingRoundComplete() {
    if (this.phase === 'PREFLOP' && this.currentBet === BIG_BLIND) {
      const bbPlayer = this.players[this.bigBlindIndex]
      if (bbPlayer && bbPlayer.status === 'active' && !bbPlayer.hasActed) return false
    }

    // 只检查仍可行动的玩家（allin 玩家已无法行动，不参与此判断）
    const activePlayers = this.players.filter(p => p.status === 'active')
    return activePlayers.every(p => p.hasActed) &&
           activePlayers.every(p => p.bet === this.currentBet)
  }

  _startTurnTimer() {
    clearTimeout(this.turnTimer)
    this.turnTimer = setTimeout(() => {
      this.turnTimer = null
      const currentPlayer = this.players[this.currentPlayerIndex]
      if (!currentPlayer) return
      if (this.phase === 'WAITING' || this.phase === 'SHOWDOWN') return
      if (currentPlayer.status === 'active') {
        // AFK 或其他未行动情况：直接 fold
        try { this.handleAction(currentPlayer.id, 'fold') } catch (e) { /* 忽略 */ }
      } else if (currentPlayer.status === 'disconnected') {
        // 断线玩家：直接标为 fold 并推进（不走 handleAction，因其要求 active 状态）
        currentPlayer.status = 'folded'
        this._advance()
      }
    }, TURN_TIMEOUT)
    this.turnTimer.unref?.()
  }

  _nextPhase() {
    // 重置本轮 bet 和 hasActed
    this.players.forEach(p => {
      if (p.status === 'active') {
        p.bet = 0
        p.hasActed = false
      }
    })
    this.currentBet = 0
    this.minRaiseIncrement = BIG_BLIND
    this.lastAggressor = -1
    this.bigBlindIndex = -1

    const phaseOrder = ['PREFLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN']
    const idx = phaseOrder.indexOf(this.phase)
    this.phase = phaseOrder[idx + 1] || 'SHOWDOWN'

    if (this.phase === 'FLOP') {
      this.communityCards.push(...this.deck.deal(3))
    } else if (this.phase === 'TURN' || this.phase === 'RIVER') {
      this.communityCards.push(...this.deck.deal(1))
    } else if (this.phase === 'SHOWDOWN') {
      return this._endRound()
    }

    // 从庄家左手边第一个活跃玩家开始
    let start = (this.dealer + 1) % this.players.length
    let startLoop = 0
    while (
      (this.players[start].status === 'folded' ||
       this.players[start].status === 'out' ||
       this.players[start].status === 'allin' ||
       this.players[start].status === 'disconnected') &&
      startLoop < this.players.length
    ) {
      start = (start + 1) % this.players.length
      startLoop++
    }
    this.currentPlayerIndex = start
    this._notifyChange()

    // 若无人可行动（全员 allin），自动推进到下一阶段（每张牌展示 1.5 秒）
    const canAct = this.players.filter(p => p.status === 'active')
    if (canAct.length === 0) {
      setTimeout(() => { if (this.phase !== 'WAITING') this._nextPhase() }, 500)
    } else {
      this._startTurnTimer()
    }
  }

  _endRound() {
    clearTimeout(this.turnTimer)
    this.turnTimer = null
    this.phase = 'SHOWDOWN'
    const activePlayers = this.players.filter(p => p.status === 'active' || p.status === 'allin')
    const contributionById = new Map(
      this.players.map(player => [player.id, this._getRoundContribution(player)])
    )
    const potLayers = this._buildPotLayers(contributionById, activePlayers)

    // 全员弃牌或断线：判给本轮投入最多的非 out 玩家，不改写其状态；无人可选时清池退出
    if (activePlayers.length === 0) {
      const fallback = this.players
        .filter(p => p.status !== 'out')
        .sort((a, b) => (contributionById.get(b.id) || 0) - (contributionById.get(a.id) || 0))[0]
      if (!fallback) {
        this.pot = 0
        this.pots = []
        return
      }
      activePlayers.push(fallback)
    }

    let winners = []
    let showdownPlayers = []
    let winningCommunityCards = []
    let evaluated = []

    if (activePlayers.length === 1) {
      // 弃牌获胜：不展示手牌对比，公共牌全部正常显示（不置灰）
      winners = [activePlayers[0]]
      winningCommunityCards = [...this.communityCards]
    } else {
      const allCards = this.communityCards
      evaluated = activePlayers.map(p => ({
        player: p,
        hand: HandEvaluator.evaluate([...p.holeCards, ...allCards])
      }))
      evaluated.sort((a, b) => HandEvaluator.compare(b.hand, a.hand))
      const topHand = evaluated[0].hand
      // 找出所有手牌相同强度的赢家（Split Pot）
      winners = evaluated
        .filter(e => HandEvaluator.compare(e.hand, topHand) === 0)
        .map(e => e.player)

      const winnerIds = new Set(winners.map(w => w.id))

      // 计算每位摊牌玩家的手牌及胜利牌
      showdownPlayers = evaluated.map(e => {
        const isWinner = winnerIds.has(e.player.id)
        const winningCards = isWinner
          ? HandEvaluator.getWinningCards(e.player.holeCards, allCards, e.hand.bestCombo).winningCards
          : []
        return {
          id: e.player.id,
          name: e.player.name,
          holeCards: e.player.holeCards,
          handName: e.hand.name,
          winningCards,
        }
      })

      // 胜者最佳牌型中属于公共牌的部分
      const winnerEval = evaluated.find(e => winnerIds.has(e.player.id))
      winningCommunityCards = (winnerEval?.hand?.bestCombo || []).filter(card =>
        allCards.some(cc => cc.rank === card.rank && cc.suit === card.suit)
      )
    }

    // 主池/边池分配
    const totalPot = this.pot
    if (activePlayers.length === 1) {
      winners[0].chips += totalPot
    } else {
      const evaluatedById = new Map(evaluated.map(e => [e.player.id, e.hand]))
      potLayers.forEach(layer => {
        const contenders = activePlayers.filter(p => layer.eligiblePlayers.has(p.id))
        if (contenders.length === 0) return
        if (contenders.length === 1) {
          contenders[0].chips += layer.amount
          return
        }

        let bestHand = null
        let layerWinners = []
        contenders.forEach(player => {
          const hand = evaluatedById.get(player.id)
          if (!hand) return
          if (!bestHand || HandEvaluator.compare(hand, bestHand) > 0) {
            bestHand = hand
            layerWinners = [player]
          } else if (HandEvaluator.compare(hand, bestHand) === 0) {
            layerWinners.push(player)
          }
        })

        if (layerWinners.length === 0) return
        const share = Math.floor(layer.amount / layerWinners.length)
        layerWinners.forEach(winner => { winner.chips += share })
        const remainder = layer.amount % layerWinners.length
        if (remainder > 0) layerWinners[0].chips += remainder
      })
    }

    const winner = winners[0]
    const winAmount = totalPot
    this.pot = 0
    this.pots = []

    const playerResults = this.players.map(p => ({
      id: p.id,
      name: p.name,
      chipChange: p.status === 'out' ? 0 : p.chips - (p.chipsBefore ?? p.chips),
      chips: p.chips,
    }))

    // 更新积分榜
    this._updateLeaderboard(playerResults)

    this._notifyChange({
      winner: winners.map(w => w.id).join(','),
      winnerName: winners.length === 1 ? winner.name : winners.map(w => w.name).join(' & '),
      winnerChips: winAmount,
      playerResults,
      showdownPlayers,
      winningCommunityCards,
    })

    // 准备下局
    const resetTimer = setTimeout(() => {
      // ✅ 防护：玩家可能在延迟期间离开，或已被外部重置
      if (this.players.length === 0) return
      if (this.phase === 'WAITING') return
      const livingPlayers = this.players.filter(p => p.status !== 'out')
      if (livingPlayers.length === 0) return

      this.phase = 'WAITING'
      this.players.forEach(p => {
        p.isDealer = false
        if (p.chips <= 0) {
          p.status = 'out'
          this._startOutTimer(p.id)  // 20s 内未补筹则自动踢出
        } else {
          p.status = 'ready'
        }
      })
      // dealer 推进，跳过 'out' 玩家，用计数器防止无限循环
      this.dealer = (this.dealer + 1) % this.players.length
      let loopCount = 0
      while (this.players[this.dealer]?.status === 'out' && loopCount < this.players.length) {
        this.dealer = (this.dealer + 1) % this.players.length
        loopCount++
      }
      if (this.players[this.dealer]) {
        this.players[this.dealer].isDealer = true
      }
      this._notifyChange({})
    }, 1000)
    resetTimer.unref?.()
  }

  // 游戏中途人数不足时，重置为等待界面（只保留仍在线的玩家）
  resetToWaiting(connectedIds) {
    clearTimeout(this.turnTimer)
    this.turnTimer = null
    this.players = this.players.filter(p => connectedIds.includes(p.id))
    this.phase = 'WAITING'
    this.communityCards = []
    this.pot = 0
    this.pots = []
    this.currentBet = 0
    this.minRaiseIncrement = BIG_BLIND
    this.lastAggressor = -1
    this.bigBlindIndex = -1
    this.deck = null
    this.currentPlayerIndex = 0
    this.players.forEach(p => {
      p.bet = 0
      p.holeCards = []
      p.hasActed = false
      p.isDealer = false
      p.status = 'waiting'
    })
    if (this.players.length > 0) {
      this.dealer = 0
      this.players[0].isDealer = true
    }
  }

  // 更新积分榜
  _updateLeaderboard(playerResults) {
    playerResults.forEach(result => {
      if (result.chipChange === 0) return // out 玩家不计入积分榜
      let entry = this.leaderboard.find(e => e.id === result.id)
      if (entry) {
        entry.totalChange += result.chipChange
        entry.currentChips = result.chips
      } else {
        this.leaderboard.push({
          id: result.id,
          name: result.name,
          currentChips: result.chips,
          totalChange: result.chipChange,
        })
      }
    })
  }

  // 获取排序后的积分榜
  getLeaderboard() {
    return [...this.leaderboard].sort((a, b) => b.totalChange - a.totalChange)
  }

  getPublicState(viewerId) {
    return {
      roomId: this.roomId,
      phase: this.phase,
      pot: this.pot,
      communityCards: this.communityCards,
      currentBet: this.currentBet,
      minRaiseTotal: this.currentBet + this.minRaiseIncrement,
      minRaiseIncrement: this.minRaiseIncrement,
      currentPlayerIndex: this.currentPlayerIndex,
      dealer: this.dealer,
      leaderboard: this.getLeaderboard(),
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        chips: p.chips,
        bet: p.bet,
        status: p.status,
        isDealer: p.isDealer,
        holeCards: (p.id === viewerId || this.phase === 'SHOWDOWN') ? p.holeCards : null,
        cardCount: p.holeCards.length,
      }))
    }
  }

  _notifyChange(extra = {}) {
    if (this.onStateChange) this.onStateChange(extra)
  }

  _getRoundContribution(player) {
    const chipsBefore = Number.isFinite(player.chipsBefore) ? player.chipsBefore : player.chips
    return Math.max(0, chipsBefore - player.chips)
  }

  _buildPotLayers(contributionById, activePlayers) {
    const levels = [...new Set(
      activePlayers
        .map(player => contributionById.get(player.id) || 0)
        .filter(amount => amount > 0)
    )].sort((a, b) => a - b)

    const layers = []
    let previous = 0

    levels.forEach(level => {
      const amount = [...contributionById.values()].reduce((sum, contribution) => {
        const capped = Math.min(contribution, level)
        return sum + Math.max(0, capped - previous)
      }, 0)
      previous = level
      if (amount <= 0) return

      const eligiblePlayers = new Set(
        activePlayers
          .filter(player => (contributionById.get(player.id) || 0) >= level)
          .map(player => player.id)
      )

      layers.push({ amount, eligiblePlayers })
    })

    return layers
  }
}
