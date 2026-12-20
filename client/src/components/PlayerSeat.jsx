import { useState, useEffect } from 'react'
import Card from './Card'

const TURN_SECONDS = 30

const STATUS_LABEL = {
  folded: '弃牌',
  allin: 'ALL IN',
  out: '出局',
  waiting: '未准备',
  ready: '已准备',
  disconnected: '离线',
}

function initialsOf(name = '') {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  return [...trimmed][0].toUpperCase()
}

export default function PlayerSeat({ player, isCurrentPlayer, isMe, style }) {
  const [timeLeft, setTimeLeft] = useState(TURN_SECONDS)

  useEffect(() => {
    if (!isCurrentPlayer) {
      setTimeLeft(TURN_SECONDS)
      return
    }
    setTimeLeft(TURN_SECONDS)
    const interval = setInterval(() => {
      setTimeLeft(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(interval)
  }, [isCurrentPlayer])

  if (!player) {
    return <div className="seat seat-empty" style={style} aria-hidden="true" />
  }

  const statusLabel = STATUS_LABEL[player.status] || ''
  const ringDeg = Math.max(0, (timeLeft / TURN_SECONDS) * 360)

  return (
    <div
      className={`seat ${isMe ? 'seat-me' : ''} ${isCurrentPlayer ? 'seat-turn' : ''} seat-status-${player.status}`}
      style={style}
    >
      <div className="seat-body">
        <div
          className={`avatar-ring ${isCurrentPlayer ? 'is-live' : ''}`}
          style={isCurrentPlayer ? { '--ring': `${ringDeg}deg` } : undefined}
        >
          <div className="avatar">
            {initialsOf(player.name)}
          </div>
          {player.isDealer && <span className="dealer-chip" aria-label="庄家">D</span>}
        </div>

        <div className="seat-info">
          <span className="seat-name">
            {player.name}
            {isMe && <span className="me-tag">你</span>}
            {isCurrentPlayer && <span className="seat-timer mono">{timeLeft}s</span>}
          </span>
          <span className="seat-chips mono">
            <span className="chip-dot" aria-hidden="true" />
            {Number(player.chips || 0).toLocaleString('zh-CN')}
          </span>
        </div>

        <div className="seat-cards">
          {player.holeCards
            ? player.holeCards.map((c, i) => (
                <div key={i} className="seat-card" style={{ '--i': i }}>
                  <Card card={c} small />
                </div>
              ))
            : player.cardCount > 0
              ? Array(player.cardCount).fill(null).map((_, i) => (
                  <div key={i} className="seat-card" style={{ '--i': i }}>
                    <Card faceDown small />
                  </div>
                ))
              : null}
        </div>

        {player.bet > 0 && (
          <div className="seat-bet mono">
            <span className="chip-dot gold" aria-hidden="true" />
            {Number(player.bet).toLocaleString('zh-CN')}
          </div>
        )}

        {statusLabel && (
          <div className={`seat-status ${player.status}`}>{statusLabel}</div>
        )}
      </div>
    </div>
  )
}
