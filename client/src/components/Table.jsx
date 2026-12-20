import { useState, useEffect, useMemo, useRef } from 'react'
import PlayerSeat from './PlayerSeat'
import ActionPanel from './ActionPanel'
import Card from './Card'
import ReplenishPanel from './ReplenishPanel'
import ChatBox from './ChatBox'
import LeaderboardPanel from './LeaderboardPanel'
import { getSocket } from '../hooks/useSocket'
import './Table.css'

const PHASE_LABEL = {
  WAITING: '等待开局',
  PREFLOP: '翻牌前',
  FLOP: '翻牌',
  TURN: '转牌',
  RIVER: '河牌',
  SHOWDOWN: '摊牌',
}

function seatStyle(rel, total) {
  const angle = Math.PI / 2 + (rel * 2 * Math.PI) / total
  const x = 50 + 38 * Math.cos(angle)
  const y = 50 + 34 * Math.sin(angle)
  return { left: `${x}%`, top: `${y}%` }
}

export default function Table({
  gameState, myId, roomId, onAction, onStartGame, onReady, onUnready, onLeaveRoom,
  doReplenish, outCountdown, onSendChat, error,
}) {
  const [settlement, setSettlement] = useState(null)
  const [lastSettlement, setLastSettlement] = useState(null)
  const [showHistory, setShowHistory] = useState(false)
  const [chatMessages, setChatMessages] = useState([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerTab, setDrawerTab] = useState('chat')
  const prevPhaseRef = useRef(null)
  const socket = getSocket()

  const players = gameState?.players || []
  const myIndex = players.findIndex(p => p.id === myId)

  const seats = useMemo(() => {
    const total = players.length
    if (!total) return []
    return players.map((player, index) => {
      const rel = myIndex >= 0
        ? ((index - myIndex) % total + total) % total
        : index
      return { player, rel, style: seatStyle(rel, total) }
    })
  }, [players, myIndex])

  useEffect(() => {
    if (!gameState) return
    const { phase } = gameState
    if (phase === 'SHOWDOWN' && gameState.winner && prevPhaseRef.current !== 'SHOWDOWN') {
      const activePlayers = (gameState.players || []).filter(
        p => p.holeCards && p.holeCards.length > 0 && p.status !== 'folded' && p.status !== 'out'
      )
      const isByFold = activePlayers.length <= 1
      const settlementData = {
        winner: gameState.winner,
        winnerName: gameState.winnerName,
        winnerChips: gameState.winnerChips,
        playerResults: gameState.playerResults || [],
        communityCards: gameState.communityCards || [],
        winningCommunityCards: gameState.winningCommunityCards || [],
        showdownPlayers: isByFold ? [] : (gameState.showdownPlayers || []),
      }
      setSettlement(settlementData)
      setLastSettlement(settlementData)
    }
    prevPhaseRef.current = phase
  }, [gameState])

  useEffect(() => {
    if (!showHistory) return
    const handler = (e) => {
      if (!e.target.closest('.history-wrap')) setShowHistory(false)
    }
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [showHistory])

  useEffect(() => {
    const handleChatReceive = (message) => {
      setChatMessages(prev => (prev.some(m => m.id === message.id) ? prev : [...prev, message]))
    }
    socket.on('chat:receive', handleChatReceive)
    return () => socket.off('chat:receive', handleChatReceive)
  }, [socket])

  useEffect(() => {
    if (gameState?.lastSettlement && !lastSettlement) setLastSettlement(gameState.lastSettlement)
  }, [gameState, lastSettlement])

  useEffect(() => {
    if (gameState?.messages && gameState.messages.length > 0) setChatMessages(gameState.messages)
  }, [gameState])

  if (!gameState) {
    return (
      <div className="table-screen">
        <div className="app-bg" />
        <div className="table-loading">正在进入牌桌…</div>
      </div>
    )
  }

  const { phase, pot, communityCards, currentBet, currentPlayerIndex } = gameState
  const myPlayer = players[myIndex]
  const currentPlayer = players[currentPlayerIndex]
  const isHost = myPlayer?.isDealer === true
  const isReady = myPlayer?.status === 'ready'
  const allOthersReady = players.filter(p => p.id !== myId && p.status !== 'out').every(p => p.status === 'ready')
  const inHand = phase !== 'WAITING' && phase !== 'SHOWDOWN'

  return (
    <div className={`table-screen ${inHand ? 'in-hand' : 'in-waiting'}`}>
      <div className="app-bg" />

      <header className="table-topbar">
        <div className="room-pill">
          <span className="room-label">房间</span>
          <strong className="mono">{roomId}</strong>
        </div>

        <div className="topbar-actions">
          <button className="icon-btn" onClick={() => setDrawerOpen(v => !v)} aria-expanded={drawerOpen}>
            面板
          </button>
          <div className="history-wrap">
            <button
              className="icon-btn"
              onClick={(e) => { e.stopPropagation(); setShowHistory(v => !v) }}
              disabled={!lastSettlement}
            >
              历史
            </button>
            {showHistory && lastSettlement && (
              <div className="history-pop">
                <SettlementContent settlement={lastSettlement} compact />
              </div>
            )}
          </div>
          <button className="icon-btn danger" onClick={onLeaveRoom}>退出</button>
        </div>
      </header>

      {error && <div className="toast">{error}</div>}
      {myIndex < 0 && <div className="toast">你不在本局</div>}

      <main className="table-stage">
        <div className="felt">
          <div className="felt-ring" aria-hidden="true" />

          <div className="table-center">
            <div className="phase-badge">{PHASE_LABEL[phase] || phase}</div>

            <div className="community-cards">
              {Array(5).fill(null).map((_, i) => (
                <div key={i} className={`community-slot ${communityCards[i] ? 'filled' : ''}`}>
                  {communityCards[i]
                    ? <Card card={communityCards[i]} />
                    : <span className="slot-dot" aria-hidden="true" />}
                </div>
              ))}
            </div>

            <div className="pot-pill">
              <span className="chip-dot gold" aria-hidden="true" />
              <span className="pot-label">底池</span>
              <strong className="mono">{Number(pot || 0).toLocaleString('zh-CN')}</strong>
              {currentBet > 0 && (
                <span className="pot-bet mono">当前注 {Number(currentBet).toLocaleString('zh-CN')}</span>
              )}
            </div>
          </div>

          {seats.map(({ player, style }) => (
            <PlayerSeat
              key={player.id}
              player={player}
              style={style}
              isMe={myIndex >= 0 && player.id === myId}
              isCurrentPlayer={inHand && currentPlayer?.id === player.id}
            />
          ))}
        </div>

        {phase === 'WAITING' && players.length < 2 && (
          <div className="waiting-hint">等待其他玩家加入…</div>
        )}
      </main>

      {phase === 'WAITING' && players.length >= 2 && !settlement && (
        <div className="start-bar">
          {isHost ? (
            <button className="btn btn-primary" onClick={onStartGame} disabled={!allOthersReady}>
              开始游戏
            </button>
          ) : isReady ? (
            <button className="btn btn-ghost" onClick={onUnready}>取消准备</button>
          ) : (
            <button className="btn btn-primary" onClick={onReady}>准备</button>
          )}
          {isHost && !allOthersReady && <span className="start-hint">等待其他玩家准备</span>}
        </div>
      )}

      {inHand && <ActionPanel gameState={gameState} myId={myId} onAction={onAction} />}

      {drawerOpen && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />}

      <aside className={`side-drawer ${drawerOpen ? 'open' : ''}`} aria-hidden={!drawerOpen}>
        <div className="drawer-tabs" role="tablist">
          {[
            ['chat', '聊天'],
            ['leaderboard', '积分榜'],
            ['info', '信息'],
          ].map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={drawerTab === key}
              className={`drawer-tab ${drawerTab === key ? 'active' : ''}`}
              onClick={() => setDrawerTab(key)}
            >
              {label}
            </button>
          ))}
          <button className="drawer-close" onClick={() => setDrawerOpen(false)} aria-label="关闭">×</button>
        </div>

        <div className="drawer-body">
          {drawerTab === 'chat' && (
            <ChatBox messages={chatMessages} onSendMessage={onSendChat} myId={myId} />
          )}
          {drawerTab === 'leaderboard' && <LeaderboardPanel entries={gameState.leaderboard || []} />}
          {drawerTab === 'info' && (
            <div className="info-panel">
              <div className="info-row"><span>房间号</span><strong className="mono">{roomId}</strong></div>
              <div className="info-row"><span>阶段</span><strong>{PHASE_LABEL[phase] || phase}</strong></div>
              <div className="info-row"><span>人数</span><strong>{players.length} / 9</strong></div>
              <div className="info-row"><span>我的筹码</span><strong className="mono">{myIndex >= 0 ? Number(myPlayer?.chips || 0).toLocaleString('zh-CN') : '—'}</strong></div>
              <div className="info-row"><span>我的状态</span><strong>{myIndex >= 0 ? (myPlayer?.status || '—') : '不在本局'}</strong></div>
              <button className="btn btn-ghost btn-block info-leave" onClick={onLeaveRoom}>退出房间</button>
            </div>
          )}
        </div>
      </aside>

      {settlement && (
        <div className="modal-overlay settlement-overlay">
          <div className="settlement-card" role="dialog" aria-modal="true">
            <SettlementContent settlement={settlement} />
            <button className="btn btn-primary btn-block settlement-continue" onClick={() => setSettlement(null)}>
              继续
            </button>
          </div>
        </div>
      )}

      {!settlement && (outCountdown != null || (phase === 'WAITING' && myPlayer?.status === 'out')) && (
        <ReplenishPanel countdown={outCountdown} onReplenish={doReplenish} onLeaveRoom={onLeaveRoom} />
      )}
    </div>
  )
}

function SettlementContent({ settlement, compact = false }) {
  if (!settlement) return null
  const winnerIds = (settlement.winner || '').split(',').filter(Boolean)

  return (
    <div className={`settlement-content ${compact ? 'compact' : ''}`}>
      {!compact && <div className="settlement-eyebrow">本局结算</div>}
      <h2 className="settlement-winner">🏆 {settlement.winnerName} 获胜</h2>
      <div className="settlement-pot mono">赢得底池 {Number(settlement.winnerChips || 0).toLocaleString('zh-CN')}</div>

      {settlement.communityCards.length > 0 && (
        <div className="settlement-section">
          <div className="s-section-label">公共牌</div>
          <div className="s-cards">
            {settlement.communityCards.map((card, i) => {
              const isWinningCard = settlement.winningCommunityCards.some(
                wc => wc.rank === card.rank && wc.suit === card.suit
              )
              return <Card key={i} card={card} small={compact} dimmed={!isWinningCard} />
            })}
          </div>
        </div>
      )}

      {settlement.showdownPlayers.length > 0 && (
        <div className="settlement-section">
          <div className="s-section-label">亮牌</div>
          <div className="s-hands">
            {settlement.showdownPlayers.map(p => {
              const isWinner = winnerIds.includes(p.id)
              const isWinningCard = (card) => isWinner && p.winningCards?.some(
                wc => wc.rank === card.rank && wc.suit === card.suit
              )
              return (
                <div key={p.id} className={`s-hand ${isWinner ? 'winner' : ''}`}>
                  <div className="s-hand-info">
                    <span className="s-hand-name">{p.name}</span>
                    {p.handName && <span className="s-hand-type">{p.handName}</span>}
                  </div>
                  <div className="s-cards">
                    {p.holeCards.map((card, i) => (
                      <Card key={i} card={card} small={compact} dimmed={!isWinningCard(card)} />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="s-results">
        {settlement.playerResults.map(p => (
          <div key={p.id} className={`s-row ${winnerIds.includes(p.id) ? 'winner-row' : ''}`}>
            <span className="s-name">{p.name}</span>
            <span className={`s-change mono ${p.chipChange >= 0 ? 'positive' : 'negative'}`}>
              {p.chipChange >= 0 ? '+' : ''}{p.chipChange}
            </span>
            <span className="s-chips mono">{Number(p.chips).toLocaleString('zh-CN')}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
