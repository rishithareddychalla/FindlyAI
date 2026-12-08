import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  Eye,
  GitCompare,
  Handshake,
  Lock,
  Moon,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { api } from '@/services/api';

interface PublicStatsResponse {
  configured: boolean;
  stats: {
    totalLostReports: number;
    totalFoundReports: number;
    totalMatches: number;
    successfulRecoveries: number;
    activeInstitutions: number;
  };
}

const AGENTS = [
  {
    name: 'Supervisor Agent',
    role: 'Orchestrates LangGraph state, retries, and policy checks across every case.',
    icon: Bot,
  },
  {
    name: 'Vision Intelligence',
    role: 'Gemini Vision + OpenCLIP extract attributes and normalized 512-d image embeddings.',
    icon: Eye,
  },
  {
    name: 'Semantic Matching',
    role: 'pgvector multimodal scoring across image, text, campus location, and time decay.',
    icon: GitCompare,
  },
  {
    name: 'Verification Agent',
    role: 'Generates private ownership questions from encrypted clues without leaking answers.',
    icon: ShieldCheck,
  },
  {
    name: 'Recovery Coordinator',
    role: 'Schedules safe staffed campus handovers only after dual confirmation.',
    icon: Handshake,
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const { data } = useQuery({
    queryKey: ['public-stats'],
    queryFn: () => api.get<PublicStatsResponse>('/dashboard/public-stats', { skipAuth: true }),
    retry: false,
  });

  const stats = data?.stats;

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top Navbar */}
      <header className="border-b border-border/70 bg-surface/60 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="font-bold text-lg tracking-tight">Findly AI</span>
          </Link>

          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            {user ? (
              <Button asChild>
                <Link to="/dashboard">Open Dashboard</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost">
                  <Link to="/auth">Sign in</Link>
                </Button>
                <Button asChild>
                  <Link to="/auth?mode=signup">Get Started</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden py-16 sm:py-24">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.18),_transparent_60%)] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center relative">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-7 space-y-6"
          >
            <Badge variant="default" className="px-3 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              Autonomous Multi-Agent Campus Recovery
            </Badge>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08]">
              Your belongings.{' '}
              <span className="bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                Found intelligently.
              </span>
            </h1>
            <p className="text-base sm:text-lg text-muted-foreground max-w-2xl">
              Findly AI replaces chaotic lost-and-found spreadsheets with multimodal computer vision,
              pgvector semantic matching, and LangGraph verification agents that protect private ownership clues.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button asChild size="lg">
                <Link to={user ? '/report/lost' : '/auth?next=/report/lost'}>
                  Report Lost Item
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to={user ? '/report/found' : '/auth?next=/report/found'}>
                  <SearchCheck className="h-4 w-4 text-secondary" />
                  Report Found Item
                </Link>
              </Button>
            </div>
          </motion.div>

          {/* Product Visualization */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-5"
          >
            <Card className="border-primary/30 bg-surface/90 shadow-2xl overflow-hidden">
              <CardContent className="p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Live Pipeline Architecture
                  </span>
                  <Badge variant="success">LangGraph Active</Badge>
                </div>
                <div className="space-y-3">
                  {[
                    ['1. Vision Agent', 'OpenCLIP 512-d vector + Gemini Vision attributes'],
                    ['2. Matching Agent', '0.40 Visual + 0.25 Text + 0.20 Location + 0.15 Time'],
                    ['3. Verification Agent', 'Encrypted clue challenge · Zero answer leakage'],
                    ['4. Recovery Agent', 'Staffed campus desk · Dual confirmation'],
                  ].map(([title, desc]) => (
                    <div key={title} className="rounded-lg border border-border/80 bg-card p-3">
                      <p className="text-xs font-semibold text-foreground">{title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </section>

      {/* Real Database Statistics */}
      <section className="py-12 border-y border-border/70 bg-surface/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
            <h2 className="text-lg font-semibold">Live Platform Telemetry</h2>
            <span className="text-xs text-muted-foreground">
              {data?.configured
                ? 'Backed directly by PostgreSQL database records'
                : 'Connect Supabase credentials in .env to view live database counts'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              ['Lost Reports', stats?.totalLostReports ?? 0],
              ['Found Reports', stats?.totalFoundReports ?? 0],
              ['AI Candidate Matches', stats?.totalMatches ?? 0],
              ['Completed Recoveries', stats?.successfulRecoveries ?? 0],
              ['Active Institutions', stats?.activeInstitutions ?? 0],
            ].map(([label, val]) => (
              <Card key={String(label)}>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-2xl font-bold mt-1 tabular-nums">{val}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Multi-Agent Workflow */}
      <section className="py-16 sm:py-20 max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">How the Multi-Agent Network Works</h2>
          <p className="text-sm sm:text-base text-muted-foreground">
            Every submitted report triggers an idempotent, traceable LangGraph investigation pipeline across five specialist agents.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          {AGENTS.map((agent) => {
            const Icon = agent.icon;
            return (
              <Card key={agent.name} className="border-border/80">
                <CardContent className="p-5 space-y-3">
                  <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-semibold text-sm">{agent.name}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{agent.role}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Privacy & Security */}
      <section className="py-14 border-t border-border/70 bg-surface/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <Lock className="h-6 w-6 text-primary" />
            <h3 className="font-semibold">Encrypted Ownership Clues</h3>
            <p className="text-xs text-muted-foreground">
              Private identifying details (stickers, wallet contents, serial marks) are AES-256-GCM encrypted and stripped from public APIs and notifications.
            </p>
          </div>
          <div className="space-y-2">
            <ShieldCheck className="h-6 w-6 text-secondary" />
            <h3 className="font-semibold">Human-in-the-Loop Safeguards</h3>
            <p className="text-xs text-muted-foreground">
              AI confidence scores never unilaterally award ownership. Attempt-limited verification and campus moderator escalation protect every handover.
            </p>
          </div>
          <div className="space-y-2">
            <Handshake className="h-6 w-6 text-emerald-400" />
            <h3 className="font-semibold">Tenant-Isolated Campuses</h3>
            <p className="text-xs text-muted-foreground">
              PostgreSQL Row-Level Security isolates each institution, campus building, and handover desk.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>Findly AI · Autonomous Lost-and-Found Intelligence Network</p>
          <p>Institutional Support · Campus Security & Student Affairs Integration</p>
        </div>
      </footer>
    </div>
  );
}
