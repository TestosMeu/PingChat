import {
  ArrowDown as PhArrowDown,
  Warning as PhWarning,
  ArrowBendUpLeft,
  ArrowBendUpRight,
  ArrowCounterClockwise,
  ArrowsClockwise,
  ArrowLeft as PhArrowLeft,
  Bell as PhBell,
  BellSlash,
  BookOpen as PhBookOpen,
  Buildings,
  Camera as PhCamera,
  CaretDown as PhCaretDown,
  Chat,
  ChatCircleDots,
  Check as PhCheck,
  Checks,
  Compass as PhCompass,
  Copy as PhCopy,
  DeviceMobile,
  DotsThree,
  DownloadSimple,
  Eye as PhEye,
  Fire,
  FloppyDisk as PhFloppyDisk,
  Gear,
  Heart as PhHeart,
  Image as PhImage,
  Lightning,
  ListBullets as PhListBullets,
  MagnifyingGlass,
  MapPin as PhMapPin,
  Microphone,
  Monitor as PhMonitor,
  Moon as PhMoon,
  PaperPlaneRight,
  Pause as PhPause,
  PencilSimple,
  Play as PhPlay,
  Plus as PhPlus,
  PushPin,
  ShareFat,
  Smiley,
  Sparkle,
  SpeakerHigh,
  Stack,
  Stop,
  Sun as PhSun,
  Trash,
  UploadSimple,
  UserMinus as PhUserMinus,
  UserPlus as PhUserPlus,
  Users as PhUsers,
  WifiHigh,
  WifiSlash,
  X as PhX,
} from '@phosphor-icons/react';
import type { ComponentType } from 'react';
import type { IconProps, IconWeight } from '@phosphor-icons/react';

export interface AppIconProps extends Omit<IconProps, 'weight' | 'size'> {
  size?: number | string;
  strokeWidth?: number;
  fill?: string;
  weight?: IconWeight;
}

function createIcon(Base: ComponentType<IconProps>, defaultWeight: IconWeight = 'bold') {
  return function AppIcon({ strokeWidth, fill, weight, size = 18, ...rest }: AppIconProps) {
    const resolvedWeight: IconWeight =
      weight ??
      (fill && fill !== 'none'
        ? 'fill'
        : strokeWidth !== undefined && strokeWidth <= 1.5
          ? 'thin'
          : defaultWeight);
    return <Base weight={resolvedWeight} size={size} {...rest} />;
  };
}

// App-level icon pack: Phosphor Icons (MIT, open source).
// Names mirror the previous pack so component code stays untouched.
export const AlertTriangle = createIcon(PhWarning);
export const ArrowDown = createIcon(PhArrowDown);
export const CaretDown = createIcon(PhCaretDown);
export const ArrowLeft = createIcon(PhArrowLeft);
export const Bell = createIcon(PhBell);
export const BellOff = createIcon(BellSlash);
export const BookOpen = createIcon(PhBookOpen);
export const Building2 = createIcon(Buildings);
export const Camera = createIcon(PhCamera);
export const Check = createIcon(PhCheck);
export const CheckCheck = createIcon(Checks);
export const Compass = createIcon(PhCompass);
export const Copy = createIcon(PhCopy);
export const CornerUpLeft = createIcon(ArrowBendUpLeft);
export const Download = createIcon(DownloadSimple);
export const Eye = createIcon(PhEye);
export const Flame = createIcon(Fire);
export const Forward = createIcon(ShareFat);
export const FloppyDisk = createIcon(PhFloppyDisk);
export const Heart = createIcon(PhHeart);
export const ImageIcon = createIcon(PhImage);
export const Layers = createIcon(Stack);
export const Logs = createIcon(PhListBullets);
export const MapPin = createIcon(PhMapPin);
export const MessageCircle = createIcon(ChatCircleDots);
export const MessageSquare = createIcon(Chat);
export const Mic = createIcon(Microphone);
export const Monitor = createIcon(PhMonitor);
export const Moon = createIcon(PhMoon);
export const MoreHorizontal = createIcon(DotsThree);
export const Pause = createIcon(PhPause);
export const Pencil = createIcon(PencilSimple);
export const Pin = createIcon(PushPin);
export const Play = createIcon(PhPlay);
export const Plus = createIcon(PhPlus);
export const RefreshCw = createIcon(ArrowsClockwise);
export const RotateCcw = createIcon(ArrowCounterClockwise);
export const Search = createIcon(MagnifyingGlass);
export const Send = createIcon(PaperPlaneRight);
export const Settings = createIcon(Gear);
export const Smile = createIcon(Smiley);
export const Smartphone = createIcon(DeviceMobile);
export const Sparkles = createIcon(Sparkle);
export const Square = createIcon(Stop);
export const Sun = createIcon(PhSun);
export const Trash2 = createIcon(Trash);
export const Upload = createIcon(UploadSimple);
export const UserMinus = createIcon(PhUserMinus);
export const UserPlus = createIcon(PhUserPlus);
export const Users = createIcon(PhUsers);
export const Volume2 = createIcon(SpeakerHigh);
export const Wifi = createIcon(WifiHigh);
export const WifiOff = createIcon(WifiSlash);
export const X = createIcon(PhX);
export const Zap = createIcon(Lightning);

// Exported raw for edge cases that want a non-default weight explicitly.
export { ArrowBendUpRight };
