import type { IconProps, IconWeight } from 'phosphor-react-native';
import type { ComponentType } from 'react';
import { usePalette } from '@/lib/theme';

// Phosphor's line icons (app-design.md, decision 30), one file per icon so the
// app carries only the ones it draws: add an export here before using a new one.
// The tab bar draws with them too (TabBar.tsx).

export { AppWindowIcon as AppWindow } from 'phosphor-react-native/src/icons/AppWindow';
export { ArchiveIcon as Archive } from 'phosphor-react-native/src/icons/Archive';
export { ArrowClockwiseIcon as ArrowClockwise } from 'phosphor-react-native/src/icons/ArrowClockwise';
export { ArrowCounterClockwiseIcon as ArrowCounterClockwise } from 'phosphor-react-native/src/icons/ArrowCounterClockwise';
export { ArrowDownIcon as ArrowDown } from 'phosphor-react-native/src/icons/ArrowDown';
export { ArrowsClockwiseIcon as ArrowsClockwise } from 'phosphor-react-native/src/icons/ArrowsClockwise';
export { ArrowsSplitIcon as ArrowsSplit } from 'phosphor-react-native/src/icons/ArrowsSplit';
export { ArrowsOutSimpleIcon as ArrowsOutSimple } from 'phosphor-react-native/src/icons/ArrowsOutSimple';
export { ArrowUpIcon as ArrowUp } from 'phosphor-react-native/src/icons/ArrowUp';
export { ArrowUUpLeftIcon as ArrowUUpLeft } from 'phosphor-react-native/src/icons/ArrowUUpLeft';
export { BankIcon as Bank } from 'phosphor-react-native/src/icons/Bank';
export { BellIcon as Bell } from 'phosphor-react-native/src/icons/Bell';
export { BellSlashIcon as BellSlash } from 'phosphor-react-native/src/icons/BellSlash';
export { BrainIcon as Brain } from 'phosphor-react-native/src/icons/Brain';
export { BuildingsIcon as Buildings } from 'phosphor-react-native/src/icons/Buildings';
export { CalendarBlankIcon as CalendarBlank } from 'phosphor-react-native/src/icons/CalendarBlank';
export { CameraIcon as Camera } from 'phosphor-react-native/src/icons/Camera';
export { CaretDoubleDownIcon as CaretDoubleDown } from 'phosphor-react-native/src/icons/CaretDoubleDown';
export { CaretDownIcon as CaretDown } from 'phosphor-react-native/src/icons/CaretDown';
export { CaretLeftIcon as CaretLeft } from 'phosphor-react-native/src/icons/CaretLeft';
export { CaretRightIcon as CaretRight } from 'phosphor-react-native/src/icons/CaretRight';
export { CaretUpIcon as CaretUp } from 'phosphor-react-native/src/icons/CaretUp';
export { ChartBarIcon as ChartBar } from 'phosphor-react-native/src/icons/ChartBar';
export { ChartLineIcon as ChartLine } from 'phosphor-react-native/src/icons/ChartLine';
export { ChartLineUpIcon as ChartLineUp } from 'phosphor-react-native/src/icons/ChartLineUp';
export { ChatCircleDotsIcon as ChatCircleDots } from 'phosphor-react-native/src/icons/ChatCircleDots';
export { ChatsCircleIcon as ChatsCircle } from 'phosphor-react-native/src/icons/ChatsCircle';
export { CheckIcon as Check } from 'phosphor-react-native/src/icons/Check';
export { CheckCircleIcon as CheckCircle } from 'phosphor-react-native/src/icons/CheckCircle';
export { ChecksIcon as Checks } from 'phosphor-react-native/src/icons/Checks';
export { ClockIcon as Clock } from 'phosphor-react-native/src/icons/Clock';
export { CloudSlashIcon as CloudSlash } from 'phosphor-react-native/src/icons/CloudSlash';
export { CoinsIcon as Coins } from 'phosphor-react-native/src/icons/Coins';
export { CopyIcon as Copy } from 'phosphor-react-native/src/icons/Copy';
export { CursorTextIcon as CursorText } from 'phosphor-react-native/src/icons/CursorText';
export { DiceFiveIcon as DiceFive } from 'phosphor-react-native/src/icons/DiceFive';
export { DotsThreeIcon as DotsThree } from 'phosphor-react-native/src/icons/DotsThree';
export { DotsThreeVerticalIcon as DotsThreeVertical } from 'phosphor-react-native/src/icons/DotsThreeVertical';
export { DownloadSimpleIcon as DownloadSimple } from 'phosphor-react-native/src/icons/DownloadSimple';
export { EnvelopeSimpleIcon as EnvelopeSimple } from 'phosphor-react-native/src/icons/EnvelopeSimple';
export { EyeIcon as Eye } from 'phosphor-react-native/src/icons/Eye';
export { FileTextIcon as FileText } from 'phosphor-react-native/src/icons/FileText';
export { FlagIcon as Flag } from 'phosphor-react-native/src/icons/Flag';
export { FolderSimpleIcon as FolderSimple } from 'phosphor-react-native/src/icons/FolderSimple';
export { FunnelSimpleIcon as FunnelSimple } from 'phosphor-react-native/src/icons/FunnelSimple';
export { GearSixIcon as GearSix } from 'phosphor-react-native/src/icons/GearSix';
export { GitBranchIcon as GitBranch } from 'phosphor-react-native/src/icons/GitBranch';
export { GlobeIcon as Globe } from 'phosphor-react-native/src/icons/Globe';
export { HandPalmIcon as HandPalm } from 'phosphor-react-native/src/icons/HandPalm';
export { HandshakeIcon as Handshake } from 'phosphor-react-native/src/icons/Handshake';
export { HashIcon as Hash } from 'phosphor-react-native/src/icons/Hash';
export { HeadphonesIcon as Headphones } from 'phosphor-react-native/src/icons/Headphones';
export { ImageSquareIcon as ImageSquare } from 'phosphor-react-native/src/icons/ImageSquare';
export { InstagramLogoIcon as InstagramLogo } from 'phosphor-react-native/src/icons/InstagramLogo';
export { KanbanIcon as Kanban } from 'phosphor-react-native/src/icons/Kanban';
export { KeyboardIcon as Keyboard } from 'phosphor-react-native/src/icons/Keyboard';
export { KeyIcon as Key } from 'phosphor-react-native/src/icons/Key';
export { LightningIcon as Lightning } from 'phosphor-react-native/src/icons/Lightning';
export { LinkSimpleIcon as LinkSimple } from 'phosphor-react-native/src/icons/LinkSimple';
export { ListBulletsIcon as ListBullets } from 'phosphor-react-native/src/icons/ListBullets';
export { LockSimpleIcon as LockSimple } from 'phosphor-react-native/src/icons/LockSimple';
export { MagnifyingGlassIcon as MagnifyingGlass } from 'phosphor-react-native/src/icons/MagnifyingGlass';
export { MapTrifoldIcon as MapTrifold } from 'phosphor-react-native/src/icons/MapTrifold';
export { MicrophoneIcon as Microphone } from 'phosphor-react-native/src/icons/Microphone';
export { MinusIcon as Minus } from 'phosphor-react-native/src/icons/Minus';
export { NewspaperIcon as Newspaper } from 'phosphor-react-native/src/icons/Newspaper';
export { PaintBrushIcon as PaintBrush } from 'phosphor-react-native/src/icons/PaintBrush';
export { PaperclipIcon as Paperclip } from 'phosphor-react-native/src/icons/Paperclip';
export { PaperPlaneRightIcon as PaperPlaneRight } from 'phosphor-react-native/src/icons/PaperPlaneRight';
export { PauseIcon as Pause } from 'phosphor-react-native/src/icons/Pause';
export { PencilSimpleIcon as PencilSimple } from 'phosphor-react-native/src/icons/PencilSimple';
export { PhoneIcon as Phone } from 'phosphor-react-native/src/icons/Phone';
export { PlayIcon as Play } from 'phosphor-react-native/src/icons/Play';
export { PlusIcon as Plus } from 'phosphor-react-native/src/icons/Plus';
export { ProhibitIcon as Prohibit } from 'phosphor-react-native/src/icons/Prohibit';
export { PushPinIcon as PushPin } from 'phosphor-react-native/src/icons/PushPin';
export { RowsIcon as Rows } from 'phosphor-react-native/src/icons/Rows';
export { SealCheckIcon as SealCheck } from 'phosphor-react-native/src/icons/SealCheck';
export { ShareFatIcon as ShareFat } from 'phosphor-react-native/src/icons/ShareFat';
export { ShieldWarningIcon as ShieldWarning } from 'phosphor-react-native/src/icons/ShieldWarning';
export { SidebarSimpleIcon as SidebarSimple } from 'phosphor-react-native/src/icons/SidebarSimple';
export { SignatureIcon as Signature } from 'phosphor-react-native/src/icons/Signature';
export { SignOutIcon as SignOut } from 'phosphor-react-native/src/icons/SignOut';
export { SmileyIcon as Smiley } from 'phosphor-react-native/src/icons/Smiley';
export { SparkleIcon as Sparkle } from 'phosphor-react-native/src/icons/Sparkle';
export { SquaresFourIcon as SquaresFour } from 'phosphor-react-native/src/icons/SquaresFour';
export { StopIcon as Stop } from 'phosphor-react-native/src/icons/Stop';
export { TableIcon as Table } from 'phosphor-react-native/src/icons/Table';
export { TargetIcon as Target } from 'phosphor-react-native/src/icons/Target';
export { TrashIcon as Trash } from 'phosphor-react-native/src/icons/Trash';
export { TrayIcon as Tray } from 'phosphor-react-native/src/icons/Tray';
export { UserIcon as User } from 'phosphor-react-native/src/icons/User';
export { UserPlusIcon as UserPlus } from 'phosphor-react-native/src/icons/UserPlus';
export { UsersThreeIcon as UsersThree } from 'phosphor-react-native/src/icons/UsersThree';
export { WarningCircleIcon as WarningCircle } from 'phosphor-react-native/src/icons/WarningCircle';
export { WhatsappLogoIcon as WhatsappLogo } from 'phosphor-react-native/src/icons/WhatsappLogo';
export { WifiSlashIcon as WifiSlash } from 'phosphor-react-native/src/icons/WifiSlash';
export { XIcon as X } from 'phosphor-react-native/src/icons/X';
export { XCircleIcon as XCircle } from 'phosphor-react-native/src/icons/XCircle';

export type IconComponent = ComponentType<IconProps>;

/** An icon in the app's colours: ink, 22 points, Phosphor's light line. */
export function Icon({
  icon: I,
  size = 22,
  color,
  weight = 'light',
}: {
  icon: IconComponent;
  size?: number;
  color?: string;
  weight?: IconWeight;
}) {
  const c = usePalette();
  return <I size={size} color={color ?? c.ink} weight={weight} />;
}
