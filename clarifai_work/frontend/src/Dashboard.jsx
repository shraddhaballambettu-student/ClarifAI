import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle, FileText, MessageCircle, Network, ShieldCheck } from 'lucide-react';
import api from './api';

function TrendChart({ points }) {
  const width = 680;
  const height = 250;
  const left = 42;
  const right = 660;
  const top = 24;
  const bottom = 194;
  const x = index => left + index * (right - left) / Math.max(points.length - 1, 1);
  const y = value => bottom - Math.max(0, Math.min(100, value)) * (bottom - top) / 100;
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(point.accuracy)}`).join(' ');

  if (!points.some(point => point.questions > 0)) return <p className="text-sm text-slate-500">Complete a quiz to start your trend graph.</p>;

  return <div className="w-full overflow-x-auto">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Quiz accuracy over the last seven days" className="w-full min-w-[520px]">
      {[0, 50, 100].map(value => <g key={value}>
        <line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="#e2e8f0" />
        <text x="4" y={y(value) + 4} fontSize="12" fill="#64748b">{value}%</text>
      </g>)}
      <path d={path} fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => <g key={point.date}>
        <circle cx={x(index)} cy={y(point.accuracy)} r="5" fill="#4f46e5" />
        <text x={x(index)} y="222" textAnchor="middle" fontSize="11" fill="#64748b">{point.date.slice(5)}</text>
        <title>{`${point.date}: ${point.accuracy}% accuracy, ${point.questions} questions`}</title>
      </g>)}
    </svg>
  </div>;
}

function CategoryChart({ categories }) {
  if (!categories.length) return <p className="text-sm text-slate-500">Category analysis appears after your first quiz.</p>;
  return <div className="space-y-4">
    {categories.map(item => <div key={item.category}>
      <div className="mb-1 flex justify-between gap-3 text-sm">
        <span className="font-medium text-slate-700">{item.category}</span>
        <span className="text-slate-500">{item.accuracy}% · {item.attempts} attempts</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, item.accuracy))}%` }} />
      </div>
    </div>)}
  </div>;
}

export default function Dashboard() {
  const [user, setUser] = useState(null);
  const [progress, setProgress] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/me'), api.get('/study/progress'), api.get('/evaluation/summary')])
      .then(([userResponse, progressResponse, evaluationResponse]) => {
        if (!active) return;
        setUser(userResponse.data);
        setProgress(progressResponse.data);
        setEvaluation(evaluationResponse.data);
      })
      .catch(requestError => {
        if (active) setError(requestError.response?.data?.detail || 'Could not load dashboard analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const feedbackRate = evaluation?.feedback_events
    ? Math.round(evaluation.accepted_suggestions * 100 / evaluation.feedback_events)
    : null;
  const metrics = [
    ['Quiz attempts', progress?.attempts ?? 0],
    ['Questions answered', progress?.questions_answered ?? 0],
    ['Overall accuracy', `${progress?.accuracy ?? 0}%`],
    ['Suggestions accepted', feedbackRate === null ? '—' : `${feedbackRate}%`],
  ];
  const shortcuts = [
    ['Study Mode', 'Practice with randomized quizzes and AI flashcards', '/study', BookOpen],
    ['Chats', 'Review and manage conversations', '/chats', MessageCircle],
    ['Meaning Radar', 'Explore possible interpretations', '/analyzer', ShieldCheck],
    ['MeaningLock', 'Review saved intent passports', '/intents', CheckCircle],
    ['Documents', 'Search uploaded documents', '/documents', FileText],
    ['Federated Learning', 'View the privacy research demo', '/federated', Network],
  ];

  return <>
    <div className="mb-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Your workspace</p>
      <h1 className="mt-1 text-3xl font-bold">Welcome{user?.name ? `, ${user.name}` : ''}</h1>
      <p className="mt-2 text-slate-500">Review your learning progress and continue where you left off.</p>
    </div>

    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading ? <p role="status" className="text-slate-500">Loading your analytics…</p> : <>
      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Learning summary">
        {metrics.map(([label, value]) => <div className="panel p-5" key={label}>
          <p className="text-sm text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">{value}</p>
        </div>)}
      </section>

      <section className="mb-5 grid gap-4 xl:grid-cols-5">
        <div className="panel p-5 xl:col-span-3">
          <div className="mb-3">
            <h2 className="font-bold text-lg">Accuracy trend</h2>
            <p className="text-sm text-slate-500">Daily quiz accuracy over the last seven days</p>
          </div>
          <TrendChart points={progress?.trend || []} />
        </div>
        <div className="panel p-5 xl:col-span-2">
          <h2 className="font-bold text-lg">Performance by category</h2>
          <p className="mb-5 text-sm text-slate-500">Accuracy across your quiz history</p>
          <CategoryChart categories={progress?.categories || []} />
        </div>
      </section>

      <section className="mb-7 panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-lg">Recent study sessions</h2>
            <p className="text-sm text-slate-500">Your latest quiz results</p>
          </div>
          <Link className="text-sm font-semibold text-indigo-700 hover:underline" to="/study">Go to Study Mode</Link>
        </div>
        {progress?.recent_attempts?.length ? <div className="divide-y divide-slate-100">
          {progress.recent_attempts.slice(0, 5).map((attempt, index) => <div key={`${attempt.created_at}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div>
              <p className="font-medium">{attempt.category}</p>
              <p className="text-slate-500">{attempt.created_at ? new Date(attempt.created_at).toLocaleString() : 'Date unavailable'}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold">{attempt.score}/{attempt.total} correct</p>
              <p className="text-slate-500">{attempt.accuracy}%</p>
            </div>
          </div>)}
        </div> : <p className="text-sm text-slate-500">No quiz sessions yet. Start a quiz to see your progress here.</p>}
      </section>
    </>}

    <section>
      <h2 className="mb-3 text-xl font-bold">Explore ClarifAI</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shortcuts.map(([title, description, href, Icon]) => <Link to={href} key={href} className="panel p-5 transition hover:border-indigo-300">
          <Icon className="mb-3 text-indigo-600" size={20} />
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </Link>)}
      </div>
    </section>
  </>;
}
