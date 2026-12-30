import { useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Compass,
  Heart,
  Image as ImageIcon,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CharacterCard, MomentPost, UserPersona } from '../types';
import { resizeImageToDataUrl } from '../utils/cardParser';
import { formatTimeShort, getMoodMeta } from '../utils/id';
import { Avatar } from './Avatar';

interface MomentsViewProps {
  posts: MomentPost[];
  characters: CharacterCard[];
  activePersona: UserPersona | undefined;
  isGenerating: boolean;
  onCreateUserPost: (content: string, photoDataUrl?: string) => void;
  onGenerateCharPost: (characterId: string | 'random', kind: 'moment' | 'diary') => void;
  onToggleLike: (postId: string) => void;
  onAddUserComment: (postId: string, content: string) => void;
  onTriggerCharReactions: (postId: string) => void;
  onDeletePost: (postId: string) => void;
}

export function MomentsView({
  posts,
  characters,
  activePersona,
  isGenerating,
  onCreateUserPost,
  onGenerateCharPost,
  onToggleLike,
  onAddUserComment,
  onTriggerCharReactions,
  onDeletePost,
}: MomentsViewProps) {
  const [filter, setFilter] = useState<'all' | 'moment' | 'diary'>('all');
  const [draft, setDraft] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [selectedCharId, setSelectedCharId] = useState<string>('random');
  const fileRef = useRef<HTMLInputElement>(null);

  const visiblePosts = posts.filter((p) => {
    if (filter === 'all') return true;
    const k = p.kind || 'moment';
    return k === filter;
  });

  const handleAttachPhoto = async (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const dataUrl = await resizeImageToDataUrl(file, 640, 'image/jpeg', 0.84).catch(() => undefined);
    if (dataUrl) setPhotoUrl(dataUrl);
  };

  const handlePublishUserPost = () => {
    const clean = draft.trim();
    if (!clean && !photoUrl) return;
    onCreateUserPost(clean, photoUrl);
    setDraft('');
    setPhotoUrl(undefined);
  };

  const resolveAuthorAvatar = (authorId: string) => {
    if (authorId === 'user') return activePersona?.avatar;
    return characters.find((c) => c.id === authorId)?.avatar;
  };

  const resolveName = (id: string) => {
    if (id === 'user') return activePersona?.name || 'You';
    const ch = characters.find((c) => c.id === id);
    return ch ? ch.alias || ch.name : id;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Compass size={18} color="var(--wechat-green)" />
          <span className="panel-title">Moments &amp; Diary</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {(['all', 'moment', 'diary'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className={`btn btn-sm ${filter === tab ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilter(tab)}
            >
              {tab === 'all' ? 'All' : tab === 'moment' ? 'Moments' : 'Diary'}
            </button>
          ))}
        </div>
      </div>

      <div className="scroll-list" style={{ padding: 16 }}>
        <div style={{ maxWidth: 680, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* COMPOSER & AI GENERATOR CARD */}
          <div className="section-card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Avatar
                src={activePersona?.avatar}
                name={activePersona?.name || 'You'}
                size={38}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <textarea
                  rows={2}
                  placeholder="Share a Moment with your contacts..."
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  style={{
                    width: '100%',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 10,
                    padding: '8px 10px',
                    fontSize: 13.5,
                    color: 'var(--text-primary)',
                    resize: 'vertical',
                  }}
                />
                {photoUrl && (
                  <div style={{ position: 'relative', display: 'inline-block', marginTop: 8 }}>
                    <img
                      src={photoUrl}
                      alt="Moment preview"
                      style={{ maxHeight: 140, borderRadius: 8, display: 'block' }}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setPhotoUrl(undefined)}
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        width: 22,
                        height: 22,
                        background: 'rgba(0,0,0,0.65)',
                        color: '#fff',
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginTop: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        handleAttachPhoto(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileRef.current?.click()}
                    >
                      <ImageIcon size={13} /> Photo
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!draft.trim() && !photoUrl}
                    onClick={handlePublishUserPost}
                  >
                    <Send size={13} /> Post Moment
                  </button>
                </div>
              </div>
            </div>

            {characters.length > 0 && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <select
                  value={selectedCharId}
                  onChange={(e) => setSelectedCharId(e.target.value)}
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 8,
                    padding: '5px 8px',
                    fontSize: 12,
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="random">Random Character</option>
                  {characters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.alias || ch.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isGenerating}
                  onClick={() => onGenerateCharPost(selectedCharId, 'moment')}
                >
                  <Sparkles size={13} color="var(--wechat-green)" />{' '}
                  {isGenerating ? 'Writing...' : 'New Character Moment'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isGenerating}
                  onClick={() => onGenerateCharPost(selectedCharId, 'diary')}
                >
                  <BookOpen size={13} /> Write Diary Entry
                </button>
              </div>
            )}
          </div>

          {/* FEED */}
          {visiblePosts.length === 0 ? (
            <div className="empty-state" style={{ padding: '44px 20px' }}>
              <Compass size={42} opacity={0.22} />
              <p style={{ fontSize: 13.5, marginTop: 8 }}>No Moments or Diary entries yet.</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Post something yourself, or let a character write a Moment or 1st-person Diary
                reflection about your recent chats and Office scenes.
              </p>
            </div>
          ) : (
            visiblePosts.map((post) => {
              const isDiary = post.kind === 'diary';
              const likedByUser = post.likes.includes('user');
              const moodMeta = getMoodMeta(post.mood);
              const cDraft = commentDrafts[post.id] || '';

              return (
                <article
                  key={post.id}
                  className="section-card"
                  style={{
                    marginBottom: 0,
                    borderLeft: isDiary ? '3px solid var(--info)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <Avatar
                        src={resolveAuthorAvatar(post.authorId)}
                        name={post.authorName}
                        size={40}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600, fontSize: 14 }}>{post.authorName}</span>
                          {isDiary && (
                            <span
                              className="pill-tag"
                              style={{ background: 'rgba(59, 130, 246, 0.14)', color: 'var(--info)' }}
                            >
                              <BookOpen size={10} /> Personal Diary
                            </span>
                          )}
                          {moodMeta && (
                            <span className="mood-badge">
                              {moodMeta.emoji} {moodMeta.label}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {formatTimeShort(post.timestamp)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="Delete post"
                      onClick={() => onDeletePost(post.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div
                    style={{
                      marginTop: 10,
                      fontSize: 14,
                      lineHeight: 1.58,
                      whiteSpace: 'pre-wrap',
                      fontStyle: isDiary ? 'italic' : 'normal',
                    }}
                  >
                    {post.content}
                  </div>

                  {post.photoDataUrl && (
                    <img
                      src={post.photoDataUrl}
                      alt="Moment attachment"
                      style={{
                        marginTop: 10,
                        maxWidth: '100%',
                        maxHeight: 320,
                        borderRadius: 10,
                        display: 'block',
                      }}
                    />
                  )}

                  {!post.photoDataUrl && post.photoCaption && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Camera size={15} color="var(--wechat-green)" style={{ flexShrink: 0 }} />
                      <span>{post.photoCaption}</span>
                    </div>
                  )}

                  {/* ACTIONS ROW */}
                  {!isDiary && (
                    <>
                      <div
                        style={{
                          marginTop: 12,
                          paddingTop: 8,
                          borderTop: '1px solid var(--border-subtle)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onToggleLike(post.id)}
                          >
                            <Heart
                              size={13}
                              color={likedByUser ? '#f43f5e' : undefined}
                              fill={likedByUser ? '#f43f5e' : 'none'}
                            />{' '}
                            {post.likes.length > 0 ? post.likes.length : 'Like'}
                          </button>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            <MessageSquare size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                            {post.comments.length}
                          </span>
                        </div>
                        {characters.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isGenerating}
                            onClick={() => onTriggerCharReactions(post.id)}
                            title="Let characters react and comment on this Moment"
                          >
                            <Sparkles size={12} color="var(--wechat-green)" /> Let others react
                          </button>
                        )}
                      </div>

                      {post.likes.length > 0 && (
                        <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          ❤️ {post.likes.map(resolveName).join(', ')}
                        </div>
                      )}

                      {post.comments.length > 0 && (
                        <div
                          style={{
                            marginTop: 8,
                            padding: '8px 10px',
                            borderRadius: 8,
                            background: 'var(--bg-input)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          {post.comments.map((c) => (
                            <div key={c.id} style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                              <strong style={{ color: 'var(--wechat-green)' }}>{c.authorName}:</strong>{' '}
                              <span>{c.content}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                        <input
                          type="text"
                          placeholder="Write a comment..."
                          value={cDraft}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && cDraft.trim()) {
                              onAddUserComment(post.id, cDraft.trim());
                              setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
                            }
                          }}
                          style={{
                            flex: 1,
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 8,
                            padding: '6px 10px',
                            fontSize: 12.5,
                            color: 'var(--text-primary)',
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!cDraft.trim()}
                          onClick={() => {
                            if (!cDraft.trim()) return;
                            onAddUserComment(post.id, cDraft.trim());
                            setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
                          }}
                        >
                          Send
                        </button>
                      </div>
                    </>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
