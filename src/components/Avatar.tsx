import type { CharacterCard } from '../types';
import { getAvatarColor, getInitials } from '../utils/id';

interface AvatarProps {
  src?: string;
  name: string;
  size?: number;
  badge?: number;
  presence?: 'online' | 'busy' | 'away';
}

export function Avatar({ src, name, size = 42, badge, presence }: AvatarProps) {
  return (
    <div className="avatar-wrap" style={{ width: size, height: size }}>
      <div
        className="avatar-box"
        style={{
          width: size,
          height: size,
          fontSize: `calc(${Math.max(11, Math.round(size * 0.36))}px * var(--font-scale, 1))`,
          background: src ? 'transparent' : getAvatarColor(name || 'X'),
        }}
      >
        {src ? <img src={src} alt={name} /> : getInitials(name)}
      </div>
      {badge && badge > 0 ? (
        <span className="unread-badge">{badge > 99 ? '99+' : badge}</span>
      ) : null}
      {presence ? (
        <span
          className={`presence-dot ${presence}`}
          title={presence === 'online' ? 'Online' : presence === 'busy' ? 'Busy' : 'Away'}
        />
      ) : null}
    </div>
  );
}

interface GroupAvatarProps {
  members: CharacterCard[];
  customAvatar?: string;
  title: string;
  size?: number;
  badge?: number;
}

export function GroupAvatar({ members, customAvatar, title, size = 42, badge }: GroupAvatarProps) {
  if (customAvatar) {
    return <Avatar src={customAvatar} name={title} size={size} badge={badge} />;
  }

  const shown = members.slice(0, 9);
  const cols = shown.length <= 4 ? 2 : 3;
  const cellFont = Math.max(8, Math.round((size / cols) * 0.45));

  return (
    <div className="avatar-wrap" style={{ width: size, height: size }}>
      <div
        className="group-avatar-grid"
        style={{
          width: size,
          height: size,
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
        }}
      >
        {shown.length === 0 ? (
          <div
            className="avatar-box"
            style={{
              gridColumn: '1 / -1',
              background: getAvatarColor(title),
              fontSize: `calc(${Math.round(size * 0.35)}px * var(--font-scale, 1))`,
            }}
          >
            {getInitials(title)}
          </div>
        ) : (
          shown.map((m) => (
            <div
              key={m.id}
              style={{
                borderRadius: 2,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: m.avatar ? 'transparent' : getAvatarColor(m.name),
                color: '#fff',
                fontSize: `calc(${cellFont}px * var(--font-scale, 1))`,
                fontWeight: 600,
              }}
            >
              {m.avatar ? (
                <img
                  src={m.avatar}
                  alt={m.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                getInitials(m.name)
              )}
            </div>
          ))
        )}
      </div>
      {badge && badge > 0 ? (
        <span className="unread-badge">{badge > 99 ? '99+' : badge}</span>
      ) : null}
    </div>
  );
}
