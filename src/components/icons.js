import { createElement, forwardRef } from 'react';
import {
  ActivityIcon as HActivity,
  AlertCircleIcon as HAlertCircle,
  Alert02Icon as HAlertTriangle,
  AppleIcon as HApple,
  ArrowDownIcon as HArrowDown,
  ArrowDownRightIcon as HArrowDownRight,
  ArrowDownToLineIcon as HArrowDownToLine,
  ArrowLeftIcon as HArrowLeft,
  ArrowLeftRightIcon as HArrowLeftRight,
  LayoutTwoColumnIcon as HColumns2,
  ArrowRightIcon as HArrowRight,
  ArrowUpIcon as HArrowUp,
  ArrowUpDownIcon as HArrowUpDown,
  ArrowUpRightIcon as HArrowUpRight,
  BadgeCheckIcon as HBadgeCheck,
  BanIcon as HBan,
  BanknoteIcon as HBanknote,
  BedIcon as HBed,
  ChartBarLineIcon as HBarChart3,
  BellIcon as HBell,
  BellRingIcon as HBellRing,
  BotIcon as HBot,
  Building03Icon as HBuilding2,
  CalculatorIcon as HCalculator,
  Car01Icon as HCar,
  CalendarIcon as HCalendar,
  CalendarClockIcon as HCalendarClock,
  CalendarDaysIcon as HCalendarDays,
  CheckIcon as HCheck,
  CheckCheckIcon as HCheckCheck,
  CheckmarkCircle01Icon as HCheckCircle,
  CheckmarkCircle02Icon as HCheckCircle2,
  CheckmarkSquare02Icon as HCheckSquare,
  ChevronDownIcon as HChevronDown,
  ChevronLeftIcon as HChevronLeft,
  ChevronRightIcon as HChevronRight,
  ChevronUpIcon as HChevronUp,
  CircleIcon as HCircle,
  ClockIcon as HClock,
  Clock03Icon as HClock3,
  CloudOffIcon as HCloudOff,
  CoinsIcon as HCoins,
  ConstructionIcon as HConstruction,
  CopyIcon as HCopy,
  CreditCardIcon as HCreditCard,
  DatabaseIcon as HDatabase,
  DownloadIcon as HDownload,
  Edit02Icon as HEdit2,
  ExternalLinkIcon as HExternalLink,
  EyeIcon as HEye,
  EyeOffIcon as HEyeOff,
  FileCheckIcon as HFileCheck,
  FileSearchIcon as HFileSearch,
  FileTextIcon as HFileText,
  FileXIcon as HFileX,
  FilterIcon as HFilter,
  Flag01Icon as HFlag,
  FlameIcon as HFlame,
  FuelStationIcon as HFuel,
  FlaskConicalIcon as HFlaskConical,
  GaugeIcon as HGauge,
  GiftIcon as HGift,
  GlobeIcon as HGlobe,
  GoogleIcon as HGoogle,
  HandIcon as HHand,
  HandCoinsIcon as HHandCoins,
  HistoryIcon as HHistory,
  HomeIcon as HHome,
  HourglassIcon as HHourglass,
  HomeIcon as HHouse,
  ImageIcon as HImage,
  ImageIcon as HImageIcon,
  ImageOffIcon as HImageOff,
  InboxIcon as HInbox,
  InfoIcon as HInfo,
  KeyboardIcon as HKeyboard,
  KeyRoundIcon as HKeyRound,
  LandmarkIcon as HLandmark,
  LayersIcon as HLayers,
  LayoutDashboardIcon as HLayoutDashboard,
  Link01Icon as HLink2,
  UnlinkIcon as HLink2Off,
  ListChecksIcon as HListChecks,
  Loading03Icon as HLoader2,
  LockIcon as HLock,
  LockKeyholeIcon as HLockKeyhole,
  LogOutIcon as HLogOut,
  MapPinIcon as HMapPin,
  MessageSquareIcon as HMessageSquare,
  MinusIcon as HMinus,
  MonitorIcon as HMonitor,
  MoonIcon as HMoon,
  NetworkIcon as HNetwork,
  PackageIcon as HPackage,
  PaletteIcon as HPalette,
  PanelLeftIcon as HPanelLeft,
  PanelLeftCloseIcon as HPanelLeftClose,
  PanelLeftOpenIcon as HPanelLeftOpen,
  PaperclipIcon as HPaperclip,
  PercentIcon as HPercent,
  PiggyBankIcon as HPiggyBank,
  PlayIcon as HPlay,
  PlayCircleIcon as HPlayCircle,
  PlusIcon as HPlus,
  PowerIcon as HPower,
  PrinterIcon as HPrinter,
  QrCodeIcon as HQrCode,
  ReceiptIcon as HReceipt,
  RefreshCwIcon as HRefreshCw,
  RotateCcwIcon as HRotateCcw,
  SaveIcon as HSave,
  ScaleIcon as HScale,
  ScanLineIcon as HScanLine,
  ScanSearchIcon as HScanSearch,
  ScrollTextIcon as HScrollText,
  SearchIcon as HSearch,
  SendIcon as HSend,
  ServerIcon as HServer,
  SettingsIcon as HSettings,
  ShieldIcon as HShield,
  ShieldAlertIcon as HShieldAlert,
  ShieldCheckIcon as HShieldCheck,
  ShieldOffIcon as HShieldOff,
  ShieldXIcon as HShieldX,
  ShirtIcon as HShirt,
  ShoppingBag01Icon as HShoppingBag,
  ShoppingCartIcon as HShoppingCart,
  SigmaIcon as HSigma,
  SirenIcon as HSiren,
  SlidersHorizontalIcon as HSlidersHorizontal,
  SmartphoneIcon as HSmartphone,
  SnowflakeIcon as HSnowflake,
  SquareIcon as HSquare,
  StarIcon as HStar,
  StoreIcon as HStore,
  SunIcon as HSun,
  SwordsIcon as HSwords,
  TargetIcon as HTarget,
  TimerIcon as HTimer,
  ToggleLeftIcon as HToggleLeft,
  Delete02Icon as HTrash2,
  TrendingDownIcon as HTrendingDown,
  TrendingUpIcon as HTrendingUp,
  Undo02Icon as HUndo2,
  SquareUnlock02Icon as HUnlock,
  SquareUnlock01Icon as HUnlockKeyhole,
  UploadIcon as HUpload,
  UserCheckIcon as HUserCheck,
  UserCogIcon as HUserCog,
  UsersIcon as HUsers,
  UserXIcon as HUserX,
  UtensilsIcon as HUtensils,
  WalletIcon as HWallet,
  MagicWand01Icon as HWand2,
  WifiIcon as HWifi,
  WorkflowIcon as HWorkflow,
  MoreHorizontalIcon as HMoreHorizontal,
  XIcon as HX,
  CancelCircleIcon as HXCircle,
  ZapIcon as HZap,
} from '@hugeicons/core-free-icons';
import { Icon } from '@/components/Icon';

/**
 * Wraps one Hugeicons drawing as an ordinary component, so a page can write
 * <Wallet size={16} /> and pass icons around as props (`icon={Wallet}`) as
 * before. Every icon in the portal comes through here; the sizes, stroke and
 * accessibility defaults live in Icon.jsx.
 * @param {import('@hugeicons/react').IconSvgElement} data
 * @param {string} displayName
 * @returns {AppIcon}
 */
function make(data, displayName) {
  const Component = forwardRef((props, ref) => createElement(Icon, { ...props, icon: data, ref }));
  Component.displayName = displayName;
  return /** @type {AppIcon} */ (Component);
}

/** @typedef {import('react').ForwardRefExoticComponent<Omit<import('@/components/Icon').IconProps, 'icon'> & import('react').RefAttributes<SVGSVGElement>>} AppIcon */

export const Activity = make(HActivity, 'Activity');
export const AlertCircle = make(HAlertCircle, 'AlertCircle');
export const AlertTriangle = make(HAlertTriangle, 'AlertTriangle');
export const Apple = make(HApple, 'Apple');
export const ArrowDown = make(HArrowDown, 'ArrowDown');
export const ArrowDownRight = make(HArrowDownRight, 'ArrowDownRight');
export const ArrowDownToLine = make(HArrowDownToLine, 'ArrowDownToLine');
export const ArrowLeft = make(HArrowLeft, 'ArrowLeft');
export const ArrowLeftRight = make(HArrowLeftRight, 'ArrowLeftRight');
export const Columns2 = make(HColumns2, 'Columns2');
export const ArrowRight = make(HArrowRight, 'ArrowRight');
export const ArrowUp = make(HArrowUp, 'ArrowUp');
export const ArrowUpDown = make(HArrowUpDown, 'ArrowUpDown');
export const ArrowUpRight = make(HArrowUpRight, 'ArrowUpRight');
export const BadgeCheck = make(HBadgeCheck, 'BadgeCheck');
export const Ban = make(HBan, 'Ban');
export const Banknote = make(HBanknote, 'Banknote');
export const Bed = make(HBed, 'Bed');
export const BarChart3 = make(HBarChart3, 'BarChart3');
export const Bell = make(HBell, 'Bell');
export const BellRing = make(HBellRing, 'BellRing');
export const Bot = make(HBot, 'Bot');
export const Building2 = make(HBuilding2, 'Building2');
export const Calculator = make(HCalculator, 'Calculator');
export const Calendar = make(HCalendar, 'Calendar');
export const CalendarClock = make(HCalendarClock, 'CalendarClock');
export const CalendarDays = make(HCalendarDays, 'CalendarDays');
export const Check = make(HCheck, 'Check');
export const CheckCheck = make(HCheckCheck, 'CheckCheck');
export const CheckCircle = make(HCheckCircle, 'CheckCircle');
export const CheckCircle2 = make(HCheckCircle2, 'CheckCircle2');
export const CheckSquare = make(HCheckSquare, 'CheckSquare');
export const ChevronDown = make(HChevronDown, 'ChevronDown');
export const ChevronLeft = make(HChevronLeft, 'ChevronLeft');
export const ChevronRight = make(HChevronRight, 'ChevronRight');
export const ChevronUp = make(HChevronUp, 'ChevronUp');
export const Circle = make(HCircle, 'Circle');
export const Car = make(HCar, 'Car');
export const Clock = make(HClock, 'Clock');
export const Clock3 = make(HClock3, 'Clock3');
export const CloudOff = make(HCloudOff, 'CloudOff');
export const Coins = make(HCoins, 'Coins');
export const Construction = make(HConstruction, 'Construction');
export const Copy = make(HCopy, 'Copy');
export const CreditCard = make(HCreditCard, 'CreditCard');
export const Database = make(HDatabase, 'Database');
export const Download = make(HDownload, 'Download');
export const Edit2 = make(HEdit2, 'Edit2');
export const ExternalLink = make(HExternalLink, 'ExternalLink');
export const Eye = make(HEye, 'Eye');
export const EyeOff = make(HEyeOff, 'EyeOff');
export const FileCheck = make(HFileCheck, 'FileCheck');
export const FileSearch = make(HFileSearch, 'FileSearch');
export const FileText = make(HFileText, 'FileText');
export const FileX = make(HFileX, 'FileX');
export const Filter = make(HFilter, 'Filter');
export const Flag = make(HFlag, 'Flag');
export const Flame = make(HFlame, 'Flame');
export const Fuel = make(HFuel, 'Fuel');
export const FlaskConical = make(HFlaskConical, 'FlaskConical');
export const Gauge = make(HGauge, 'Gauge');
export const Gift = make(HGift, 'Gift');
export const Globe = make(HGlobe, 'Globe');
export const Google = make(HGoogle, 'Google');
export const Hand = make(HHand, 'Hand');
export const HandCoins = make(HHandCoins, 'HandCoins');
export const History = make(HHistory, 'History');
export const Home = make(HHome, 'Home');
export const Hourglass = make(HHourglass, 'Hourglass');
export const House = make(HHouse, 'House');
export const Image = make(HImage, 'Image');
export const ImageIcon = make(HImageIcon, 'ImageIcon');
export const ImageOff = make(HImageOff, 'ImageOff');
export const Inbox = make(HInbox, 'Inbox');
export const Info = make(HInfo, 'Info');
export const Keyboard = make(HKeyboard, 'Keyboard');
export const KeyRound = make(HKeyRound, 'KeyRound');
export const Landmark = make(HLandmark, 'Landmark');
export const Layers = make(HLayers, 'Layers');
export const LayoutDashboard = make(HLayoutDashboard, 'LayoutDashboard');
export const Link2 = make(HLink2, 'Link2');
export const Link2Off = make(HLink2Off, 'Link2Off');
export const ListChecks = make(HListChecks, 'ListChecks');
export const Loader2 = make(HLoader2, 'Loader2');
export const Lock = make(HLock, 'Lock');
export const LockKeyhole = make(HLockKeyhole, 'LockKeyhole');
export const LogOut = make(HLogOut, 'LogOut');
export const MapPin = make(HMapPin, 'MapPin');
export const MessageSquare = make(HMessageSquare, 'MessageSquare');
export const Minus = make(HMinus, 'Minus');
export const Monitor = make(HMonitor, 'Monitor');
export const Moon = make(HMoon, 'Moon');
export const Network = make(HNetwork, 'Network');
export const Package = make(HPackage, 'Package');
export const Palette = make(HPalette, 'Palette');
export const PanelLeft = make(HPanelLeft, 'PanelLeft');
export const PanelLeftClose = make(HPanelLeftClose, 'PanelLeftClose');
export const PanelLeftOpen = make(HPanelLeftOpen, 'PanelLeftOpen');
export const Paperclip = make(HPaperclip, 'Paperclip');
export const Percent = make(HPercent, 'Percent');
export const PiggyBank = make(HPiggyBank, 'PiggyBank');
export const Play = make(HPlay, 'Play');
export const PlayCircle = make(HPlayCircle, 'PlayCircle');
export const Plus = make(HPlus, 'Plus');
export const Power = make(HPower, 'Power');
export const Printer = make(HPrinter, 'Printer');
export const QrCode = make(HQrCode, 'QrCode');
export const Receipt = make(HReceipt, 'Receipt');
export const RefreshCw = make(HRefreshCw, 'RefreshCw');
export const RotateCcw = make(HRotateCcw, 'RotateCcw');
export const Save = make(HSave, 'Save');
export const Scale = make(HScale, 'Scale');
export const ScanLine = make(HScanLine, 'ScanLine');
export const ScanSearch = make(HScanSearch, 'ScanSearch');
export const ScrollText = make(HScrollText, 'ScrollText');
export const Search = make(HSearch, 'Search');
export const Send = make(HSend, 'Send');
export const Server = make(HServer, 'Server');
export const Settings = make(HSettings, 'Settings');
export const Shield = make(HShield, 'Shield');
export const ShieldAlert = make(HShieldAlert, 'ShieldAlert');
export const ShieldCheck = make(HShieldCheck, 'ShieldCheck');
export const ShieldOff = make(HShieldOff, 'ShieldOff');
export const ShieldX = make(HShieldX, 'ShieldX');
export const Shirt = make(HShirt, 'Shirt');
export const ShoppingBag = make(HShoppingBag, 'ShoppingBag');
export const ShoppingCart = make(HShoppingCart, 'ShoppingCart');
export const Sigma = make(HSigma, 'Sigma');
export const Siren = make(HSiren, 'Siren');
export const SlidersHorizontal = make(HSlidersHorizontal, 'SlidersHorizontal');
export const Smartphone = make(HSmartphone, 'Smartphone');
export const Snowflake = make(HSnowflake, 'Snowflake');
export const Square = make(HSquare, 'Square');
export const Star = make(HStar, 'Star');
export const Store = make(HStore, 'Store');
export const Sun = make(HSun, 'Sun');
export const Swords = make(HSwords, 'Swords');
export const Target = make(HTarget, 'Target');
export const Timer = make(HTimer, 'Timer');
export const ToggleLeft = make(HToggleLeft, 'ToggleLeft');
export const Trash2 = make(HTrash2, 'Trash2');
export const TrendingDown = make(HTrendingDown, 'TrendingDown');
export const TrendingUp = make(HTrendingUp, 'TrendingUp');
export const Undo2 = make(HUndo2, 'Undo2');
export const Unlock = make(HUnlock, 'Unlock');
export const UnlockKeyhole = make(HUnlockKeyhole, 'UnlockKeyhole');
export const Upload = make(HUpload, 'Upload');
export const UserCheck = make(HUserCheck, 'UserCheck');
export const UserCog = make(HUserCog, 'UserCog');
export const Users = make(HUsers, 'Users');
export const UserX = make(HUserX, 'UserX');
export const Utensils = make(HUtensils, 'Utensils');
export const Wallet = make(HWallet, 'Wallet');
export const Wand2 = make(HWand2, 'Wand2');
export const Wifi = make(HWifi, 'Wifi');
export const Workflow = make(HWorkflow, 'Workflow');
export const MoreHorizontal = make(HMoreHorizontal, 'MoreHorizontal');
export const X = make(HX, 'X');
export const XCircle = make(HXCircle, 'XCircle');
export const Zap = make(HZap, 'Zap');
