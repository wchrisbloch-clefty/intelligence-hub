import DailyBrief from './DailyBrief.jsx';
import OpportunityCards from './OpportunityCards.jsx';
import SignalFeed from './SignalFeed.jsx';
import ActiveProjects from './ActiveProjects.jsx';
import SkillSnapshot from './SkillSnapshot.jsx';
import ConnectedKnowledge from './ConnectedKnowledge.jsx';
import RecapCard from '../shared/RecapCard.jsx';
import DueNow from '../shared/DueNow.jsx';

// The Home section registry. HomeDashboard is a renderer over this list —
// nothing is inline, so sections can be reordered, hidden, and collapsed.
// `icon` is a lucide name (see shared/Icon). Order/visibility here are defaults;
// the user's saved layout (aether_home_layout) overrides them.
export const SECTIONS = [
  { id: 'brief',      label: 'Daily Brief',        icon: 'Zap',       component: DailyBrief,        defaultVisible: true, defaultOrder: 0 },
  // Batch AA / phase 7: what the SM-2 scheduler says is due — spacing, surfaced.
  { id: 'due',        label: 'Due for review',     icon: 'Repeat',    component: DueNow,            defaultVisible: true, defaultOrder: 1 },
  // Batch Z / Order E: the scheduled agent's output, back on Home (also in Skills → Recaps).
  { id: 'recap',      label: 'Recaps',             icon: 'CalendarClock', component: RecapCard, defaultVisible: true, defaultOrder: 1 },
  { id: 'opportunity',label: 'Blue Ocean Signals', icon: 'Waves',     component: OpportunityCards,   defaultVisible: true, defaultOrder: 1 },
  { id: 'connected',  label: 'Connected Knowledge',icon: 'Share2',    component: ConnectedKnowledge, defaultVisible: true, defaultOrder: 2 },
  { id: 'skills',     label: 'Skill Snapshot',     icon: 'Target',    component: SkillSnapshot,      defaultVisible: true, defaultOrder: 3 },
  { id: 'projects',   label: 'Active Projects',    icon: 'Layers',    component: ActiveProjects,     defaultVisible: true, defaultOrder: 4 },
  { id: 'signals',    label: 'Live Signal Feed',   icon: 'Radio',     component: SignalFeed,         defaultVisible: true, defaultOrder: 5 },
];

export const sectionById = (id) => SECTIONS.find((s) => s.id === id);
