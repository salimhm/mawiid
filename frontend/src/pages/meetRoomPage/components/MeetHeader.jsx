import { useState, useEffect, useRef, useCallback } from 'react';
import { BiSolidHand, BiSolidMicrophoneOff } from 'react-icons/bi';
import * as icons from '../../../assets/icons';
import dark_logo from '../../../assets/logo/mawiid_logo_dark_header.png';
import { NEUTRAL_COLOR } from '../../../lib/participantColor';
import { copyText } from '../../../lib/utils';
import { notify } from '../../../services/notifications';
import AnisMark from '../../../components/anis/AnisMark';
import AnisPanel from './AnisPanel';
import AdelMark from '../../../components/adel/AdelMark';
import AdelPanel from './AdelPanel';
import AzimuthMark from '../../../components/azimuth/AzimuthMark';
import AzimuthPanel from './AzimuthPanel';

const ROLE_LABELS = { host: 'Host', moderator: 'Moderator', member: 'Member', viewer: 'Viewer' };

function moderationActions(participant, localRole, moderation)
{
  const isStaff = localRole === 'host' || localRole === 'moderator';
  if (!isStaff || participant.isLocal || !participant.userId || participant.role === 'host')
    return [];
  if (localRole === 'moderator' && participant.role === 'moderator')
    return [];

  const actions = [];
  if (participant.isMicOn)
    actions.push({ label: 'Mute microphone', run: () => moderation.mute(participant, 'microphone') });
  else
    actions.push({ label: 'Ask to unmute', run: () => moderation.askToUnmute(participant, 'microphone') });
  if (participant.isCamPublished)
    actions.push({ label: 'Turn off camera', run: () => moderation.mute(participant, 'camera') });
  if (participant.role === 'viewer')
    actions.push({ label: 'Promote to member', run: () => moderation.promote(participant) });
  if (localRole === 'host' && participant.role === 'member')
    actions.push({ label: 'Make moderator', run: () => moderation.makeModerator(participant) });
  if (participant.role === 'member' || participant.role === 'moderator')
    actions.push({ label: 'Demote to viewer', run: () => moderation.demote(participant) });
  actions.push({ label: 'Remove', separated: true, run: () => moderation.remove(participant) });
  actions.push({ label: 'Remove for 10 minutes', run: () => moderation.remove(participant, 10) });
  actions.push({
    label: 'Ban from this mawiid',
    danger: true,
    run: () => window.confirm(`Ban ${participant.name}? They will not be able to rejoin.`) && moderation.ban(participant),
  });
  return actions;
}

const MESSAGE_MAX_LENGTH = 3000;
// Messages from one person within this time share a single name and time line.
const GROUP_WINDOW_MS = 5 * 60 * 1000;

const formatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// The room adds " (You)" to the local name; the panel says it its own way.
const plainName = (name = '') => name.replace(/\s*\(You\)\s*/i, '').trim();

const initialsOf = (name) => plainName(name)
  .split(/\s+/)
  .slice(0, 2)
  .map((word) => word[0] || '')
  .join('')
  .toUpperCase() || '?';

const EMOJI_GROUPS = [
  { label: 'Smileys', emojis: [['😀', 'Grinning'], ['😂', 'Tears of joy'], ['🙂', 'Slight smile'], ['😉', 'Wink'], ['😊', 'Smiling'], ['😍', 'Heart eyes'], ['🤔', 'Thinking'], ['😅', 'Sweat smile'], ['😎', 'Cool'], ['🥳', 'Party'], ['😮', 'Surprised'], ['😢', 'Crying'], ['😡', 'Angry'], ['🤯', 'Mind blown'], ['😴', 'Sleepy'], ['🙃', 'Upside down']] },
  { label: 'Gestures', emojis: [['👍', 'Thumbs up'], ['👎', 'Thumbs down'], ['👏', 'Clapping'], ['🙌', 'Raised hands'], ['👋', 'Waving'], ['🙏', 'Thank you'], ['🤝', 'Handshake'], ['✌️', 'Victory'], ['👌', 'OK'], ['💪', 'Strong'], ['🙋', 'Me'], ['👀', 'Eyes'], ['🤞', 'Fingers crossed'], ['☝️', 'One moment'], ['🫡', 'Salute'], ['🤷', 'Shrug']] },
  { label: 'Symbols', emojis: [['❤️', 'Heart'], ['🔥', 'Fire'], ['🎉', 'Celebration'], ['✅', 'Done'], ['❌', 'No'], ['⭐', 'Star'], ['💡', 'Idea'], ['🚀', 'Rocket'], ['💯', 'Hundred'], ['⏰', 'Time'], ['📌', 'Pin'], ['📎', 'Attachment'], ['☕', 'Coffee'], ['🌍', 'World'], ['🎯', 'Target'], ['❓', 'Question']] },
];
const EMOJI_NAMES = new Map(EMOJI_GROUPS.flatMap((group) => group.emojis));

// The emojis someone picked last, kept for their next meetings.
const RECENT_EMOJIS_KEY = 'mawiid.recent_emojis';
const RECENT_EMOJIS_MAX = 8;

function savedRecentEmojis()
{
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_EMOJIS_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((emoji) => EMOJI_NAMES.has(emoji)).slice(0, RECENT_EMOJIS_MAX) : [];
  } catch {
    return [];
  }
}

function rememberEmoji(emoji)
{
  try {
    const recent = [emoji, ...savedRecentEmojis().filter((item) => item !== emoji)].slice(0, RECENT_EMOJIS_MAX);
    localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(recent));
  } catch {
    // Storage blocked: the picker just has no recent row.
  }
}

// One to three emojis and nothing else: shown large, without a bubble.
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;

function EmojiPicker({ id, recent, onPick })
{
  const groups = recent.length
    ? [{ label: 'Recent', emojis: recent.map((emoji) => [emoji, EMOJI_NAMES.get(emoji)]) }, ...EMOJI_GROUPS]
    : EMOJI_GROUPS;
  return (
    <div
      id={id}
      role='group'
      aria-label='Emoji'
      className='meet-scrollbar absolute left-3 right-3 bottom-full mb-2 max-h-[min(300px,45vh)] overflow-y-auto rounded-[20px] border border-white/10 bg-[#161616] p-2 shadow-[0_16px_48px_rgba(0,0,0,0.6)]'
    >
      {groups.map((group) => (
        <div key={group.label}>
          <p className='px-2 pt-1.5 pb-1 font-inter text-[11px] text-white/40'>{group.label}</p>
          <div className='grid grid-cols-8'>
            {group.emojis.map(([emoji, name]) => (
              <button
                key={emoji}
                type='button'
                aria-label={name}
                title={name}
                onClick={(e) => onPick(emoji, e.detail > 0)}
                className='h-10 grid place-items-center rounded-xl text-[22px] leading-none hover:bg-white/[0.08] transition-colors cursor-pointer'
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ChatMessage({ message, isOwn, author, color, showAuthor, onRetry })
{
  const emojiOnly = EMOJI_ONLY.test(message.text);
  return (
    <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${showAuthor ? 'mt-4' : 'mt-1'}`}>
      {showAuthor && (
        <p className='mb-1 px-1 flex items-baseline gap-2 font-inter text-[11px] text-white/40'>
          {!isOwn && <span className='font-montserrat font-semibold text-[12px]' style={{ color: color.text }}>{author}</span>}
          <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
        </p>
      )}
      <p className={`max-w-[85%] w-fit whitespace-pre-wrap break-words select-text ${emojiOnly
        ? 'px-1 text-[34px] leading-tight'
        : `rounded-2xl px-3.5 py-2 font-inter text-[13px] leading-relaxed ${isOwn ? 'bg-primary-blue_accent text-white' : 'bg-white/[0.08] text-white/90'}`} ${message.status === 'sending' ? 'opacity-60' : ''}`}>
        {message.text}
      </p>
      {message.status === 'failed' && (
        <button type='button' className='mt-1 px-1 font-inter text-[11px] text-red-400 hover:text-red-300 cursor-pointer' onClick={() => onRetry?.(message)}>
          Not sent · Retry
        </button>
      )}
    </div>
  );
}

function RoomEventLine({ event })
{
  return (
    <p className='mt-4 text-center font-inter text-[11px] text-white/35'>
      {event.text} · {formatTime(event.createdAt)}
    </p>
  );
}

function chatTimeline(messages, roomEvents)
{
  const items = [];
  let next = 0;
  for (const message of messages) {
    while (next < roomEvents.length && roomEvents[next].createdAt < message.createdAt)
      items.push({ kind: 'event', key: roomEvents[next].key, event: roomEvents[next++] });
    items.push({ kind: 'message', key: message.key, message });
  }
  for (; next < roomEvents.length; next++)
    items.push({ kind: 'event', key: roomEvents[next].key, event: roomEvents[next] });
  return items;
}

function UnreadBadge({ count })
{
  if (!count)
    return null;
  return (
    <span className='absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-primary-red_accent text-white text-[9px] font-bold leading-4 text-center pointer-events-none'>
      {count > 99 ? '99+' : count}
    </span>
  );
}

function typingLabel(typing)
{
  if (typing.length === 1)
    return `${typing[0].name} is typing…`;
  if (typing.length === 2)
    return `${typing[0].name} and ${typing[1].name} are typing…`;
  return `${typing.length} people are typing…`;
}

function SettingSwitch({ label, description, checked, onChange })
{
  return (
    <button
      type='button'
      role='switch'
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className='w-full flex items-center justify-between gap-3 rounded-2xl px-3 py-2 text-left hover:bg-white/[0.04] transition-colors cursor-pointer'
    >
      <span className='min-w-0'>
        <span className='block font-montserrat font-medium text-[13px] text-white'>{label}</span>
        <span className='block font-inter text-[11px] text-white/45'>{description}</span>
      </span>
      <span className={`relative shrink-0 w-9 h-5 rounded-full transition-colors motion-reduce:transition-none ${checked ? 'bg-primary-blue_accent' : 'bg-white/20'}`}>
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform motion-reduce:transition-none ${checked ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  );
}

function HeaderButton({ active, label, icon, children, buttonRef, onClick, phoneHidden = false })
{
  return (
    <button
      ref={buttonRef}
      type='button'
      onClick={onClick}
      aria-label={label}
      aria-expanded={active}
      className={`h-9 sm:h-10 shrink-0 ${phoneHidden ? 'hidden sm:flex' : 'flex'} items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-full font-montserrat font-semibold text-[13px] transition-colors cursor-pointer ${active
        ? 'bg-primary-white text-primary-black'
        : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.14] hover:text-white backdrop-blur-md'}`}
    >
      {icon}
      {children}
    </button>
  );
}

function PersonRow({ participant, color, actions, open, onToggle })
{
  const role = participant.role !== 'member' && ROLE_LABELS[participant.role];
  return (
    <li>
      <div className={`flex items-center gap-3 rounded-2xl px-2 py-2 transition-colors ${open ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'}`}>
        <span
          className={`shrink-0 w-9 h-9 rounded-full grid place-items-center font-montserrat font-semibold text-[12px] text-white ${participant.isSpeaking ? 'ring-2 ring-[#8de5a2] ring-offset-2 ring-offset-[#0b0b0b]' : ''}`}
          style={{ background: color.background }}
          aria-hidden='true'
        >
          {initialsOf(participant.name)}
        </span>
        <div className='min-w-0 flex-1'>
          <p className='truncate font-montserrat font-medium text-[13px] text-white'>
            {plainName(participant.name)}
            {participant.isLocal && <span className='font-normal text-white/40'> (you)</span>}
          </p>
          {role && <p className='font-inter text-[11px] text-white/45'>{role}</p>}
        </div>
        <span className='shrink-0 flex items-center gap-2'>
          {participant.handRaised && <BiSolidHand className='w-4 h-4 text-yellow-300' role='img' aria-label='Hand raised' />}
          {!participant.isMicOn && <BiSolidMicrophoneOff className='w-4 h-4 text-white/35' role='img' aria-label='Muted' />}
        </span>
        {actions.length > 0 && (
          <button
            type='button'
            className={`shrink-0 w-8 h-8 grid place-items-center rounded-full transition-colors cursor-pointer ${open ? 'bg-white/[0.12] text-white' : 'text-white/50 hover:text-white hover:bg-white/[0.08]'}`}
            aria-expanded={open}
            aria-label={`Actions for ${plainName(participant.name)}`}
            onClick={onToggle}
          >
            {icons.dotsVerticalIcon(16, 16, 2)}
          </button>
        )}
      </div>
      {open && (
        <ul className='ml-12 mr-2 mt-1 mb-2 py-1 rounded-2xl border border-white/[0.08] bg-white/[0.03]'>
          {actions.map((action) => (
            <li key={action.label} className={action.separated ? 'mt-1 pt-1 border-t border-white/[0.08]' : ''}>
              <button
                type='button'
                className={`w-full px-3.5 py-2 text-left font-inter text-[13px] transition-colors cursor-pointer ${action.danger
                  ? 'text-red-400 hover:bg-red-500/10'
                  : 'text-white/80 hover:text-white hover:bg-white/[0.06]'}`}
                onClick={() => {
                  onToggle();
                  action.run();
                }}
              >
                {action.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function MeetHeader({ fullScreen, participants = [], localRole = '', isStaff = false, moderation, settings, onUpdateSettings, typing = [], onTyping, messages = [], roomEvents = [], hasOlderMessages = false, joinedAtMessageId = 0, loadingOlderMessages = false, onSendMessage, onRetryMessage, onLoadOlderMessages, colorOf = () => NEUTRAL_COLOR, roomCode = '', anis = null, adel = null, azimuth = null, listening = false, onEnableListening })
{
  const [actionsFor, setActionsFor] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelPage, setPanelPage] = useState('chat');
  const [chatInput, setChatInput] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState([]);
  const composerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const chatButtonRef = useRef(null);
  const peopleButtonRef = useRef(null);
  const anisButtonRef = useRef(null);
  const anisInputRef = useRef(null);
  const adelButtonRef = useRef(null);
  const azimuthButtonRef = useRef(null);
  const azimuthInputRef = useRef(null);
  const chatInputRef = useRef(null);
  const panelRef = useRef(null);
  const timeline = chatTimeline(messages, roomEvents);
  const lastMessageKey = timeline.at(-1)?.key;
  const localUserId = participants.find((participant) => participant.isLocal)?.userId;
  const [readUpToId, setReadUpToId] = useState(0);
  const [unreadMarkerKey, setUnreadMarkerKey] = useState(null);
  const unreadMarkerRef = useRef(null);
  const pendingScrollRef = useRef(null);
  const chatVisible = panelOpen && panelPage === 'chat';
  const newestMessageId = messages.reduce((max, message) => Math.max(max, message.id || 0), 0);
  const readCursor = Math.max(readUpToId, joinedAtMessageId);
  const unreadCount = chatVisible ? 0 : messages.filter((message) => message.id > readCursor && message.userId !== localUserId).length;

  useEffect(() => {
    if (chatVisible)
      setReadUpToId((current) => Math.max(current, newestMessageId));
  }, [chatVisible, newestMessageId]);

  const peopleById = new Map(participants.filter((participant) => participant.userId).map((participant) => [participant.userId, participant]));

  // You first, then raised hands, then everyone else in the room's order.
  const people = [
    ...participants.filter((participant) => participant.isLocal),
    ...participants.filter((participant) => !participant.isLocal && participant.handRaised),
    ...participants.filter((participant) => !participant.isLocal && !participant.handRaised),
  ];

  const togglePanel = useCallback((page) => {
    if (panelOpen && panelPage === page) {
      setPanelOpen(false);
    } else {
      setPanelPage(page);
      setPanelOpen(true);
    }
  }, [panelOpen, panelPage]);

  // Closing from inside the panel hands focus back to the button that opens it.
  const closePanel = useCallback(() => {
    const focusWasInside = panelRef.current?.contains(document.activeElement);
    setPanelOpen(false);
    if (focusWasInside)
      ({ chat: chatButtonRef, users: peopleButtonRef, anis: anisButtonRef, adel: adelButtonRef, azimuth: azimuthButtonRef }[panelPage] || chatButtonRef).current?.focus();
  }, [panelPage]);

  // "Hey Anis", or a click on one of its nudges, brings its tab up.
  const anisSignal = anis?.openSignal || 0;
  useEffect(() => {
    if (!anisSignal)
      return;
    setPanelPage('anis');
    setPanelOpen(true);
  }, [anisSignal]);

  const anisVisible = panelOpen && panelPage === 'anis';

  // A high flag's "Review flag" brings Adel's tab up.
  const adelSignal = adel?.openSignal || 0;
  useEffect(() => {
    if (!adelSignal)
      return;
    setPanelPage('adel');
    setPanelOpen(true);
  }, [adelSignal]);
  const showAdel = Boolean(adel?.enabled);
  const adelVisible = panelOpen && panelPage === 'adel';
  // Someone who stops being host or moderator loses the tab; the panel falls back to the chat.
  useEffect(() => {
    if (!showAdel && panelPage === 'adel')
      setPanelPage('chat');
  }, [showAdel, panelPage]);
  // "Azimuth, …" said aloud, or "Ask Azimuth" in the phone's More sheet, brings his tab up.
  const azimuthSignal = azimuth?.openSignal || 0;
  useEffect(() => {
    if (!azimuthSignal)
      return;
    setPanelPage('azimuth');
    setPanelOpen(true);
  }, [azimuthSignal]);
  const showAzimuth = Boolean(azimuth?.enabled);
  const azimuthVisible = panelOpen && panelPage === 'azimuth';
  useEffect(() => {
    if (!showAzimuth && panelPage === 'azimuth')
      setPanelPage('chat');
  }, [showAzimuth, panelPage]);
  useEffect(() => {
    if (azimuthVisible && window.matchMedia('(pointer: fine)').matches)
      azimuthInputRef.current?.focus({ preventScroll: true });
  }, [azimuthVisible]);
  // With a mouse, opening Anis puts the cursor in its question box, as for the chat.
  useEffect(() => {
    if (anisVisible && window.matchMedia('(pointer: fine)').matches)
      anisInputRef.current?.focus({ preventScroll: true });
  }, [anisVisible]);

  useEffect(() => {
    if (!panelOpen)
      return;
    const handleEscape = (e) => {
      if (e.key !== 'Escape')
        return;
      // The emoji picker closes first, leaving the panel open.
      if (emojiOpen) {
        setEmojiOpen(false);
        chatInputRef.current?.focus({ preventScroll: true });
        return;
      }
      closePanel();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [panelOpen, closePanel, emojiOpen]);

  useEffect(() => {
    if (!chatVisible)
      setEmojiOpen(false);
  }, [chatVisible]);

  // A press anywhere outside the message box and its picker closes the picker.
  useEffect(() => {
    if (!emojiOpen)
      return;
    const handlePointerDown = (e) => {
      if (!composerRef.current?.contains(e.target))
        setEmojiOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [emojiOpen]);

  // With a mouse and keyboard, opening the chat puts the cursor in the message field.
  useEffect(() => {
    if (chatVisible && window.matchMedia?.('(pointer: fine)').matches)
      chatInputRef.current?.focus({ preventScroll: true });
  }, [chatVisible]);

  useEffect(() => {
    if (!chatVisible) {
      setUnreadMarkerKey(null);
      return;
    }
    const firstUnread = messages.find((message) => message.id > readCursor && message.userId !== localUserId);
    setUnreadMarkerKey(firstUnread?.key ?? null);
    pendingScrollRef.current = firstUnread ? 'unread' : 'bottom';
  }, [chatVisible]);

  useEffect(() => {
    if (!chatVisible)
      return;
    if (pendingScrollRef.current === 'unread') {
      if (!unreadMarkerRef.current)
        return;
      unreadMarkerRef.current.scrollIntoView({ block: 'start' });
    } else {
      messagesEndRef.current?.scrollIntoView({ block: 'end' });
    }
    pendingScrollRef.current = null;
  }, [chatVisible, unreadMarkerKey, lastMessageKey]);

  const handleSendMessage = (e) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text)
      return;
    onSendMessage?.(text);
    setChatInput('');
    setEmojiOpen(false);
    onTyping?.(false);
  };

  const toggleEmoji = () => {
    // The recent row is read on opening, so it does not reshuffle while someone picks.
    if (!emojiOpen)
      setRecentEmojis(savedRecentEmojis());
    setEmojiOpen(!emojiOpen);
  };

  // Puts the emoji where the cursor was. The picker stays open for another one.
  const insertEmoji = (emoji, byPointer) => {
    const input = chatInputRef.current;
    const start = input?.selectionStart ?? chatInput.length;
    const end = input?.selectionEnd ?? chatInput.length;
    const next = chatInput.slice(0, start) + emoji + chatInput.slice(end);
    if (next.length > MESSAGE_MAX_LENGTH)
      return;
    setChatInput(next);
    onTyping?.(true);
    rememberEmoji(emoji);
    const caret = start + emoji.length;
    requestAnimationFrame(() => {
      if (!input)
        return;
      // A keyboard user stays in the picker; a mouse user goes on typing. On a touch
      // screen focusing the field would open the keyboard over the picker.
      if (byPointer && window.matchMedia?.('(pointer: fine)').matches)
        input.focus({ preventScroll: true });
      input.setSelectionRange(caret, caret);
    });
  };

  const copyCode = async () => {
    try {
      await copyText(roomCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1500);
    } catch {
      notify.error('Could not copy the meeting code.');
    }
  };

  // Left and right arrows move between the tabs.
  const pages = ['chat', 'users', ...(anis ? ['anis'] : []), ...(showAdel ? ['adel'] : []), ...(showAzimuth ? ['azimuth'] : [])];
  const fourTabs = pages.length >= 4;
  const fiveTabs = pages.length >= 5;
  const handleTabKeys = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')
      return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const nextPage = pages[(pages.indexOf(panelPage) + step + pages.length) % pages.length];
    setPanelPage(nextPage);
    e.currentTarget.querySelector(`[data-page='${nextPage}']`)?.focus();
  };

  const tabClass = (active) => `h-9 min-w-0 flex items-center justify-center gap-1.5 rounded-full font-montserrat font-semibold ${fiveTabs ? 'flex-auto text-[11px] sm:text-[12px] px-1.5 sm:px-2.5' : fourTabs ? 'text-[12px]' : 'text-[13px]'} transition-colors cursor-pointer ${active
    ? 'bg-white/[0.14] text-white'
    : 'text-white/55 hover:text-white'}`;

  let previous = null;

  return (
    <>
      <header className={fullScreen ? 'fixed top-0 left-0 right-0 z-30 h-14 sm:h-16 px-4 sm:px-12 flex items-center justify-between' : 'relative h-14 sm:h-16 px-3 sm:px-5 flex items-center justify-between'}>
        {!fullScreen && (
          <img
            src={dark_logo}
            alt="Mawiid"
            className="h-7 sm:h-8 md:h-10 lg:h-12 w-auto min-w-0 shrink object-contain object-left"
          />
        )}

        <div className='ml-auto pl-2 shrink-0 flex items-center gap-1.5 sm:gap-2'>
          <HeaderButton
            buttonRef={chatButtonRef}
            active={chatVisible}
            label={unreadCount ? `Chat, ${unreadCount} unread` : 'Chat'}
            icon={<span className='relative inline-flex'>{icons.chatIcon(18, 18, 1.8)}<UnreadBadge count={unreadCount} /></span>}
            onClick={() => togglePanel('chat')}
          >
            <span className='hidden sm:inline'>Chat</span>
          </HeaderButton>
          <HeaderButton
            buttonRef={peopleButtonRef}
            active={panelOpen && panelPage === 'users'}
            label={`People, ${participants.length}`}
            icon={icons.usersIcon(18, 18, 1.8)}
            onClick={() => togglePanel('users')}
          >
            <span className={`tabular-nums ${showAdel ? 'hidden min-[360px]:inline' : ''}`}>{participants.length}</span>
          </HeaderButton>
          {anis && (
            <HeaderButton
              buttonRef={anisButtonRef}
              active={anisVisible}
              label={anis.unseen && !anisVisible ? 'Anis, new' : 'Anis'}
              icon={<AnisMark size={20} live={anis.listening && anis.hearing} muted={!anis.listening} alert={anis.unseen && !anisVisible} />}
              onClick={() => togglePanel('anis')}
            >
              <span className='hidden sm:inline'>Anis</span>
            </HeaderButton>
          )}
          {showAdel && (
            <HeaderButton
              buttonRef={adelButtonRef}
              active={adelVisible}
              label={adel.open ? `Adel, ${adel.open} flag${adel.open > 1 ? 's' : ''} to review` : 'Adel'}
              icon={<AdelMark size={20} flagged={adel.open > 0} high={adel.counts.high > 0 && adel.open > 0} pulse={adel.pulse} alert={adel.unseen > 0 && !adelVisible} />}
              onClick={() => togglePanel('adel')}
            >
              <span className='hidden sm:inline'>Adel</span>
              {adel.open > 0 && <span className={`tabular-nums ${adelVisible ? 'text-black/55' : 'text-amber-400'}`}>{adel.open}</span>}
            </HeaderButton>
          )}
          {showAzimuth && (
            <HeaderButton
              buttonRef={azimuthButtonRef}
              active={azimuthVisible}
              // Phones with Adel have no room for a fifth button: Azimuth is in the More sheet.
              phoneHidden={showAdel}
              label={azimuth.unseen && !azimuthVisible ? 'Azimuth, new answer' : 'Azimuth'}
              icon={<AzimuthMark size={20} light={azimuthVisible} searching={azimuth.searching} found={azimuth.found && !azimuth.searching} alert={azimuth.unseen && !azimuthVisible} />}
              onClick={() => togglePanel('azimuth')}
            >
              <span className='hidden sm:inline'>Azimuth</span>
            </HeaderButton>
          )}
        </div>
      </header>

      {/* Not a dialog: the controls stay usable while it is open. */}
      <aside
        ref={panelRef}
        aria-label={{ chat: 'Chat', users: 'People', anis: 'Anis', adel: 'Adel', azimuth: 'Azimuth' }[panelPage]}
        inert={!panelOpen}
        className={`fixed z-50 inset-0 sm:inset-auto sm:top-16 sm:bottom-24 sm:right-3 lg:right-5 sm:w-[380px] flex flex-col bg-[#0b0b0b] sm:rounded-[20px] sm:border sm:border-white/10 sm:shadow-[0_16px_48px_rgba(0,0,0,0.6)] text-white transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${panelOpen ? 'translate-x-0 opacity-100' : 'translate-x-[calc(100%+24px)] opacity-0 pointer-events-none'}`}
      >
        <div className='shrink-0 flex items-center gap-2 p-3'>
          <div role='tablist' aria-label='Panel' onKeyDown={handleTabKeys} className={`flex-1 min-w-0 ${fiveTabs ? 'flex' : `grid ${['', '', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'][pages.length]}`} p-1 rounded-full bg-white/[0.06]`}>
            <button type='button' role='tab' data-page='chat' aria-selected={panelPage === 'chat'} tabIndex={panelPage === 'chat' ? 0 : -1} className={tabClass(panelPage === 'chat')} onClick={() => setPanelPage('chat')}>
              <span className='relative'>Chat<UnreadBadge count={panelPage !== 'chat' ? unreadCount : 0} /></span>
            </button>
            <button type='button' role='tab' data-page='users' aria-selected={panelPage === 'users'} tabIndex={panelPage === 'users' ? 0 : -1} className={tabClass(panelPage === 'users')} onClick={() => setPanelPage('users')}>
              People <span className={`tabular-nums text-white/45 ${fourTabs ? 'hidden sm:inline' : ''}`}>{participants.length}</span>
            </button>
            {anis && (
              <button type='button' role='tab' data-page='anis' aria-selected={panelPage === 'anis'} tabIndex={panelPage === 'anis' ? 0 : -1} className={tabClass(panelPage === 'anis')} onClick={() => setPanelPage('anis')}>
                <span className='relative'>
                  Anis
                  {anis.unseen && panelPage !== 'anis' && <span className='absolute -top-0.5 -right-2 w-1.5 h-1.5 rounded-full bg-primary-red_accent' />}
                </span>
              </button>
            )}
            {showAdel && (
              <button type='button' role='tab' data-page='adel' aria-selected={panelPage === 'adel'} tabIndex={panelPage === 'adel' ? 0 : -1} className={tabClass(panelPage === 'adel')} onClick={() => setPanelPage('adel')}>
                <span className='relative'>
                  Adel
                  {adel.unseen > 0 && panelPage !== 'adel' && <span className='absolute -top-0.5 -right-2 w-1.5 h-1.5 rounded-full bg-amber-400' />}
                </span>
              </button>
            )}
            {showAzimuth && (
              <button type='button' role='tab' data-page='azimuth' aria-selected={panelPage === 'azimuth'} tabIndex={panelPage === 'azimuth' ? 0 : -1} className={tabClass(panelPage === 'azimuth')} onClick={() => setPanelPage('azimuth')}>
                <span className='relative min-w-0 truncate'>
                  Azimuth
                </span>
                {azimuth.unseen && panelPage !== 'azimuth' && <span className='-ml-1 w-1.5 h-1.5 shrink-0 self-start mt-2 rounded-full bg-teal-300' />}
              </button>
            )}
          </div>
          <button
            type='button'
            onClick={closePanel}
            className='shrink-0 w-10 h-10 grid place-items-center rounded-full text-white/60 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
            aria-label='Close panel'
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>
          </button>
        </div>

        <div className='flex-1 min-h-0'>
          {panelPage === 'chat' && (
            <div className='h-full flex flex-col'>
              <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-4 pb-2'>
                {hasOlderMessages && (
                  <div className='flex justify-center pt-1'>
                    <button type='button' className='rounded-full px-3 py-1 font-inter text-[11px] text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer' disabled={loadingOlderMessages} onClick={onLoadOlderMessages}>
                      {loadingOlderMessages ? 'Loading…' : 'Load earlier messages'}
                    </button>
                  </div>
                )}
                {timeline.length === 0 && (
                  <div className='h-full flex flex-col items-center justify-center gap-1 px-6 text-center'>
                    <p className='font-montserrat font-semibold text-[14px] text-white/80'>No messages yet</p>
                    <p className='font-inter text-[12px] text-white/40'>Messages are seen by everyone in this mawiid.</p>
                  </div>
                )}
                {timeline.map((item) => {
                  if (item.kind === 'event') {
                    previous = null;
                    return <RoomEventLine key={item.key} event={item.event} />;
                  }
                  const { message } = item;
                  const isOwn = message.userId === localUserId;
                  const author = peopleById.get(message.userId);
                  const isUnreadStart = message.key === unreadMarkerKey;
                  const showAuthor = isUnreadStart
                    || previous?.userId !== message.userId
                    || new Date(message.createdAt) - new Date(previous.createdAt) > GROUP_WINDOW_MS;
                  previous = message;
                  return (
                    <div key={message.key}>
                      {isUnreadStart && (
                        <div ref={unreadMarkerRef} className='flex items-center gap-3 mt-4 font-inter text-[10px] font-semibold uppercase tracking-wider text-primary-red_accent'>
                          <span className='h-px flex-1 bg-primary-red_accent/40' />
                          New
                          <span className='h-px flex-1 bg-primary-red_accent/40' />
                        </div>
                      )}
                      <ChatMessage
                        message={message}
                        isOwn={isOwn}
                        author={author ? plainName(author.name) : `User #${message.userId}`}
                        color={author ? colorOf(author.id) : NEUTRAL_COLOR}
                        showAuthor={showAuthor}
                        onRetry={onRetryMessage}
                      />
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Kept at a fixed height so the list does not jump when someone starts typing. */}
              <p className='shrink-0 h-6 px-5 pt-1 truncate font-inter text-[11px] text-white/40' aria-live='polite'>
                {typing.length > 0 ? typingLabel(typing) : ''}
              </p>

              <form ref={composerRef} onSubmit={handleSendMessage} className='relative shrink-0 px-3 pb-3'>
                <div className='h-12 flex items-center pl-4 pr-1.5 gap-1 rounded-full border border-white/10 bg-white/[0.06] focus-within:border-primary-blue_accent transition-colors'>
                  <input
                    ref={chatInputRef}
                    type='text'
                    aria-label='Message'
                    placeholder='Message everyone'
                    maxLength={MESSAGE_MAX_LENGTH}
                    value={chatInput}
                    onChange={(e) => {
                      setChatInput(e.target.value);
                      onTyping?.(e.target.value.trim().length > 0);
                    }}
                    onBlur={() => onTyping?.(false)}
                    className='flex-1 min-w-0 bg-transparent font-inter text-[13px] text-white placeholder:text-white/35 outline-none'
                  />
                  <button
                    type='button'
                    aria-label='Emoji'
                    aria-expanded={emojiOpen}
                    aria-controls='chat-emoji-picker'
                    onClick={toggleEmoji}
                    className={`shrink-0 w-9 h-9 grid place-items-center rounded-full transition-colors cursor-pointer ${emojiOpen ? 'bg-white/[0.12] text-white' : 'text-white/50 hover:text-white hover:bg-white/[0.08]'}`}
                  >
                    {icons.emojiIcon(18, 18, 1.6)}
                  </button>
                  {/* Right after its button, so Tab goes from the button into the picker. */}
                  {emojiOpen && <EmojiPicker id='chat-emoji-picker' recent={recentEmojis} onPick={insertEmoji} />}
                  <button
                    type='submit'
                    aria-label='Send message'
                    disabled={!chatInput.trim()}
                    className='shrink-0 w-9 h-9 grid place-items-center rounded-full bg-primary-blue_accent text-white hover:bg-primary-blue_accent/80 transition-colors cursor-pointer disabled:bg-white/[0.08] disabled:text-white/30 disabled:cursor-default'
                  >
                    {icons.sendIcon(16, 16, 2)}
                  </button>
                </div>
              </form>
            </div>
          )}

          {panelPage === 'adel' && showAdel && (
            <AdelPanel adel={adel} visible={adelVisible} />
          )}

          {panelPage === 'azimuth' && showAzimuth && (
            <AzimuthPanel azimuth={azimuth} visible={azimuthVisible} inputRef={azimuthInputRef} listening={listening} onEnableListening={onEnableListening} />
          )}

          {panelPage === 'anis' && anis && (
            <AnisPanel anis={anis} visible={anisVisible} inputRef={anisInputRef} onEnableListening={onEnableListening} />
          )}

          {panelPage === 'users' && (
            <div className='h-full flex flex-col'>
              <ul className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-2 pb-2'>
                {people.map((participant) => (
                  <PersonRow
                    key={participant.id}
                    participant={participant}
                    color={colorOf(participant.id)}
                    actions={moderation ? moderationActions(participant, localRole, moderation) : []}
                    open={actionsFor === participant.id}
                    onToggle={() => setActionsFor(actionsFor === participant.id ? null : participant.id)}
                  />
                ))}
              </ul>

              {((isStaff && settings) || roomCode) && (
                <div className='shrink-0 flex flex-col gap-1 p-3 border-t border-white/[0.08]'>
                  {isStaff && settings && (
                    <>
                      <SettingSwitch label='Lock' description='Only host can join' checked={settings.locked} onChange={(locked) => onUpdateSettings?.({ room_locked: locked })} />
                      <SettingSwitch label='Lobby' description='Guests wait for approval' checked={settings.lobby} onChange={(lobby) => onUpdateSettings?.({ room_lobby_enabled: lobby })} />
                    </>
                  )}
                  {roomCode && (
                    <button
                      type='button'
                      onClick={copyCode}
                      className='mt-1 h-11 w-full flex items-center justify-center gap-2 rounded-full border border-white/15 font-montserrat font-semibold text-[13px] text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
                    >
                      {icons.copyIcon(16, 16, 1.6)}
                      <span aria-live='polite'>{codeCopied ? 'Code copied' : 'Copy meeting code to invite'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
