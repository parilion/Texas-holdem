import { useState } from 'react'
import './Lobby.css'

export default function Lobby({ onCreateRoom, onJoinRoom, error, kickMessage, onClearKickMessage }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [mode, setMode] = useState(null) // 'create' | 'join'
  const [localError, setLocalError] = useState(null)

  const requireName = () => {
    if (!name.trim()) {
      setLocalError('先给自己起个名字')
      return false
    }
    setLocalError(null)
    return true
  }

  const handleCreate = () => {
    if (!requireName()) return
    onCreateRoom(name.trim())
  }

  const handleJoin = () => {
    if (!requireName()) return
    if (!code.trim()) {
      setLocalError('输入 6 位房间号')
      return
    }
    onJoinRoom(code.trim().toUpperCase(), name.trim())
  }

  const notice = localError || error

  return (
    <div className="lobby">
      <div className="app-bg" />

      <header className="lobby-hero">
        <div className="brand-mark" aria-hidden="true">♠</div>
        <h1 className="brand-title">德州扑克</h1>
        <p className="brand-sub">TEXAS HOLD'EM</p>
        <p className="brand-tag">2–9 人同桌 · 实时对战</p>
      </header>

      <main className="lobby-card">
        {kickMessage && (
          <div className="lobby-banner">
            <span>{kickMessage}</span>
            <button className="banner-close" onClick={onClearKickMessage} aria-label="关闭提示">×</button>
          </div>
        )}

        <label className="lobby-label" htmlFor="nickname">昵称</label>
        <input
          id="nickname"
          className="field"
          placeholder="输入你的昵称"
          value={name}
          onChange={e => { setName(e.target.value); setLocalError(null) }}
          maxLength={12}
          autoComplete="off"
        />

        {mode === null && (
          <div className="lobby-actions">
            <button className="btn btn-primary btn-block" onClick={() => { if (requireName()) setMode('create') }}>
              创建房间
            </button>
            <button className="btn btn-ghost btn-block" onClick={() => { if (requireName()) setMode('join') }}>
              加入房间
            </button>
          </div>
        )}

        {mode === 'create' && (
          <div className="lobby-panel">
            <p className="lobby-hint">将创建一个新房间，把房间号发给朋友即可同桌。</p>
            <div className="lobby-actions">
              <button className="btn btn-primary btn-block" onClick={handleCreate}>确认创建</button>
              <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>返回</button>
            </div>
          </div>
        )}

        {mode === 'join' && (
          <div className="lobby-panel">
            <label className="lobby-label" htmlFor="room-code">房间号</label>
            <input
              id="room-code"
              className="field code-field mono"
              placeholder="6 位房间号"
              value={code}
              onChange={e => { setCode(e.target.value.toUpperCase()); setLocalError(null) }}
              maxLength={6}
              autoComplete="off"
              inputMode="text"
            />
            <div className="lobby-actions">
              <button className="btn btn-primary btn-block" onClick={handleJoin}>加入</button>
              <button className="btn btn-ghost btn-block" onClick={() => setMode(null)}>返回</button>
            </div>
          </div>
        )}

        {notice && <div className="lobby-error" role="alert">{notice}</div>}
      </main>

      <footer className="lobby-foot">无广告 · 无真钱 · 随时开局</footer>
    </div>
  )
}
