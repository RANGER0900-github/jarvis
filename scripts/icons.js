'use strict';
const icons = require('lucide');
const names =
  'Activity Mic MicOff AudioLines Settings SlidersHorizontal Blocks Cable Plug Zap Clock3 X Minus ArrowUp ArrowUpRight ArrowRight ChevronRight ChevronDown CalendarClock CircleHelp Command Globe Monitor MonitorPlay Timer History BookOpen Check CircleCheck Copy RefreshCw Play Pause Volume2 VolumeX Keyboard MessageCircle KeyboardMusic ShieldCheck Sparkles Cpu Loader CircleStop NotebookPen StickyNote MessageSquareText Info Trash2 ExternalLink LockKeyhole Power Radio Headphones KeyRound ListMusic MousePointerClick Send Layers House PanelTop Cloud Moon CloudOff TriangleAlert WifiOff Search CirclePlay RotateCcw CirclePause Dot Music2 LayoutGrid ListChecks BrainCircuit Bot MonitorCog Database Download Laptop Bell ScrollText Ellipsis LogOut Utensils Link2 Bookmark Plus ArrowLeft ChevronLeft HardDrive FolderOpen FileUp Server Compass PlugZap Unplug ListFilter ArrowDownToLine BadgeCheck Pencil Filter'.split(
    ' ',
  );
const sheet = names
  .map((name) => {
    if (!icons[name]) {
      console.log('Missing ' + name);
      return '';
    }
    const nodes = icons[name]
      .map(
        ([tag, attrs]) =>
          '<' +
          tag +
          ' ' +
          Object.entries(attrs)
            .map(([attr, value]) => attr + '="' + value + '"')
            .join(' ') +
          '/>',
      )
      .join('');
    return '<symbol id="' + name + '" viewBox="0 0 24 24">' + nodes + '</symbol>';
  })
  .join('\n');
require('fs').writeFileSync(
  'ui/icons.svg',
  '<svg xmlns="http://www.w3.org/2000/svg">\n' + sheet + '\n</svg>',
);
