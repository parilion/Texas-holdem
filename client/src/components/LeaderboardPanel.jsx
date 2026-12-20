import { useState, useEffect } from 'react'
import { getSocket } from '../hooks/useSocket'
import './LeaderboardPanel.css'

export default function LeaderboardPanel() {
  const [leaderboard, setLeaderboard] = useState([])
  const socket = getSocket()

  useEffect(() => {
    const handleLeaderboardUpdate = (data) => setLeaderboard(data)
    socket.on('leaderboard:update', handleLeaderboardUpdate)
    return () => socket.off('leaderboard:update', handleLeaderboardUpdate)
  }, [socket])

  if (leaderboard.length === 0) {
    return <div className="leaderboard-empty">还没有积分记录</div>
  }

  return (
    <ol className="leaderboard-list">
      {leaderboard.map((entry, index) => (
        <li key={entry.id} className={`leaderboard-row rank-${index + 1}`}>
          <span className="lb-rank mono">{index + 1}</span>
          <span className="lb-name">{entry.name}</span>
          <span className={`lb-change mono ${entry.totalChange >= 0 ? 'positive' : 'negative'}`}>
            {entry.totalChange >= 0 ? '+' : ''}{entry.totalChange}
          </span>
          <span className="lb-chips mono">{Number(entry.currentChips).toLocaleString('zh-CN')}</span>
        </li>
      ))}
    </ol>
  )
}
