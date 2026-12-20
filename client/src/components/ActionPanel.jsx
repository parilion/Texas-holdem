import { useState, useEffect } from 'react'

const BIG_BLIND = 4
const PCTS = [33, 50, 66, 100]

export default function ActionPanel({ gameState, myId, onAction }) {
  const me = gameState?.players?.find(p => p.id === myId)
  const currentPlayer = gameState?.players?.[gameState.currentPlayerIndex]
  const isMyTurn = currentPlayer?.id === myId
  const canCheck = isMyTurn && (gameState.currentBet === 0 || me?.bet === gameState.currentBet)
  const callAmount = gameState ? Math.min(gameState.currentBet - (me?.bet || 0), me?.chips || 0) : 0

  const minRaiseTotal = gameState?.minRaiseTotal ?? Math.max(
    (gameState?.currentBet || 0) + BIG_BLIND,
    BIG_BLIND
  )

  const myTotal = me ? me.bet + me.chips : 0
  const [raiseAmount, setRaiseAmount] = useState(myTotal)
  const [selectedPct, setSelectedPct] = useState(100)

  useEffect(() => {
    setRaiseAmount(Math.min(Math.max(minRaiseTotal, 0), myTotal))
    setSelectedPct(100)
  }, [gameState?.currentBet, gameState?.minRaiseTotal, myTotal, minRaiseTotal])

  const canRaise = me && myTotal > (gameState?.currentBet || 0)
  const effectiveMin = Math.min(minRaiseTotal, myTotal)
  const pot = gameState?.pot || 0

  const handlePctClick = (pct) => {
    setSelectedPct(pct)
    const amount = Math.floor(pot * pct / 100)
    setRaiseAmount(Math.min(Math.max(amount, effectiveMin), myTotal))
  }

  const handleSliderChange = (e) => {
    setSelectedPct(null)
    setRaiseAmount(Number(e.target.value))
  }

  if (!isMyTurn || !me || me.status !== 'active') {
    return (
      <div className="action-bar is-waiting">
        <div className="action-waiting">
          {currentPlayer ? (
            <>等待 <strong>{currentPlayer.name}</strong> 行动…</>
          ) : (
            <>等待开局…</>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="action-bar is-active">
      <div className="action-main">
        <button className="act-btn act-fold" onClick={() => onAction('fold')}>弃牌</button>
        {canCheck ? (
          <button className="act-btn act-check" onClick={() => onAction('check')}>过牌</button>
        ) : (
          <button className="act-btn act-call" onClick={() => onAction('call')}>
            跟注 <span className="mono">{callAmount.toLocaleString('zh-CN')}</span>
          </button>
        )}
        {canRaise && (
          <button className="act-btn act-raise" onClick={() => onAction('raise', raiseAmount)}>
            加注 <span className="mono">{raiseAmount.toLocaleString('zh-CN')}</span>
          </button>
        )}
      </div>

      {canRaise && (
        <div className="raise-row">
          <div className="pct-buttons">
            {PCTS.map(pct => (
              <button
                key={pct}
                className={`pct-btn ${selectedPct === pct ? 'active' : ''}`}
                onClick={() => handlePctClick(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
          <input
            type="range"
            className="raise-slider"
            min={effectiveMin}
            max={myTotal}
            value={raiseAmount}
            onChange={handleSliderChange}
            aria-label="加注金额"
          />
          <div className="slider-labels mono">
            <span>{effectiveMin.toLocaleString('zh-CN')}</span>
            <span>底池 {pot.toLocaleString('zh-CN')}</span>
            <span>{myTotal.toLocaleString('zh-CN')}</span>
          </div>
        </div>
      )}
    </div>
  )
}
