import './LeaderboardPanel.css'

export default function LeaderboardPanel({ entries = [] }) {
  if (entries.length === 0) {
    return <div className="leaderboard-empty">还没有积分记录</div>
  }

  return (
    <ol className="leaderboard-list">
      {entries.map((entry, index) => (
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
