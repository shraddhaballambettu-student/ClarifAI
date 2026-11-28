import React, { useEffect, useState } from 'react';
import { Brain, CheckCircle, ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import api from './api';

const CATEGORY_COUNTS = {
  'Ambiguity Identification': 4,
  'Meaning Interpretation': 2,
  'Semantic Preservation': 3,
  'Reference Resolution': 1,
};

function StudyMode() {
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState(null);
  const [category, setCategory] = useState('');
  const [questionCount, setQuestionCount] = useState(5);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState('');
  const [flashcardSource, setFlashcardSource] = useState('');
  const [flashcardCount, setFlashcardCount] = useState(6);
  const [allowExternalProvider, setAllowExternalProvider] = useState(false);
  const [flashcards, setFlashcards] = useState([]);
  const [revealed, setRevealed] = useState({});
  const [flashcardProvider, setFlashcardProvider] = useState('');
  const [flashcardLoading, setFlashcardLoading] = useState(false);
  const [flashcardError, setFlashcardError] = useState('');

  const questions = quiz?.questions || [];
  const maxQuestions = category ? CATEGORY_COUNTS[category] : 10;

  async function loadQuiz(selectedCategory = category, count = questionCount) {
    setQuizLoading(true);
    setQuizError('');
    try {
      const response = await api.post('/study/quiz', {
        count: Number(count),
        category: selectedCategory || null,
      });
      setQuiz(response.data);
      setAnswers({});
      setDone(false);
    } catch (requestError) {
      setQuizError(requestError.response?.data?.detail || 'Could not create a randomized quiz.');
    } finally {
      setQuizLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    api.get('/study/progress')
      .then(response => { if (active) setProgress(response.data); })
      .catch(requestError => {
        if (active) setQuizError(requestError.response?.data?.detail || 'Could not load study progress.');
      });
    api.post('/study/quiz', { count: 5, category: null })
      .then(response => { if (active) setQuiz(response.data); })
      .catch(requestError => {
        if (active) setQuizError(requestError.response?.data?.detail || 'Could not create a randomized quiz.');
      });
    return () => { active = false; };
  }, []);

  async function finishQuiz() {
    if (!quiz || questions.some(question => answers[question.id] === undefined)) return;
    const score = questions.filter(question => Number(answers[question.id]) === question.answer).length;
    setQuizError('');
    try {
      await api.post('/study/results', {
        category: quiz.category || 'Mixed practice',
        score,
        total: questions.length,
      });
      setDone(true);
      try {
        const response = await api.get('/study/progress');
        setProgress(response.data);
      } catch (requestError) {
        setQuizError(requestError.response?.data?.detail || 'Quiz saved, but progress could not be refreshed.');
      }
    } catch (requestError) {
      setQuizError(requestError.response?.data?.detail || 'Could not save quiz results.');
    }
  }

  async function generateFlashcards(event) {
    event.preventDefault();
    setFlashcardLoading(true);
    setFlashcardError('');
    setFlashcards([]);
    setRevealed({});
    try {
      const response = await api.post('/study/flashcards', {
        content: flashcardSource,
        count: Number(flashcardCount),
        allow_external_provider: allowExternalProvider,
      });
      setFlashcards(response.data.flashcards);
      setFlashcardProvider(response.data.provider);
    } catch (requestError) {
      setFlashcardError(requestError.response?.data?.detail || 'Could not generate flashcards.');
    } finally {
      setFlashcardLoading(false);
    }
  }

  const score = done
    ? questions.filter(question => Number(answers[question.id]) === question.answer).length
    : 0;

  return <>
    <div className="mb-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Practice and remember</p>
      <h1 className="mt-1 text-3xl font-bold">Study Mode</h1>
      <p className="mt-2 text-slate-500">Build understanding with randomized quizzes and AI-generated active-recall cards.</p>
    </div>

    <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Study progress">
      {[
        ['Attempts', progress?.attempts ?? 0],
        ['Questions', progress?.questions_answered ?? 0],
        ['Correct', progress?.correct ?? 0],
        ['Overall accuracy', `${progress?.accuracy ?? 0}%`],
      ].map(([label, value]) => <div className="panel p-4" key={label}>
        <p className="text-sm text-slate-500">{label}</p>
        <b className="mt-1 block text-2xl">{value}</b>
      </div>)}
    </section>

    <section className="panel mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold"><Brain size={20} className="text-indigo-600" />Randomized quiz</h2>
          <p className="mt-1 text-sm text-slate-500">Questions and answer choices are shuffled from the study question bank.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="text-sm text-slate-600">
            Category
            <select className="field mt-1 min-w-48" value={category} onChange={event => {
              const nextCategory = event.target.value;
              setCategory(nextCategory);
              setQuestionCount(current => Math.min(current, nextCategory ? CATEGORY_COUNTS[nextCategory] : 10));
            }}>
              <option value="">Mixed practice</option>
              {Object.keys(CATEGORY_COUNTS).map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="text-sm text-slate-600">
            Questions
            <select className="field mt-1" value={questionCount} onChange={event => setQuestionCount(Number(event.target.value))}>
              {[1, 2, 3, 5, 8, 10].filter(count => count <= maxQuestions).map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
        </div>
      </div>

      <button className="btn mb-4 flex items-center gap-2" onClick={() => loadQuiz()} disabled={quizLoading}>
        <RotateCcw size={16} />{quizLoading ? 'Creating quiz…' : done ? 'Try another quiz' : 'Shuffle and start a new quiz'}
      </button>
      {quizError && <p role="alert" className="mb-3 text-sm text-red-600">{quizError}</p>}

      {questions.length > 0 && <div className="space-y-4">
        {questions.map((question, index) => <article className="rounded-xl border border-slate-200 p-4" key={question.id}>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{question.category} · Question {index + 1}</p>
          <h3 className="mt-2 font-semibold">{question.question}</h3>
          <div className="mt-3 space-y-2">
            {question.options.map((option, optionIndex) => {
              const isCorrect = optionIndex === question.answer;
              const isSelected = Number(answers[question.id]) === optionIndex;
              const feedbackStyle = done && isCorrect
                ? 'border-emerald-300 bg-emerald-50'
                : done && isSelected
                  ? 'border-red-300 bg-red-50'
                  : 'border-slate-200 hover:bg-slate-50';
              return <label key={optionIndex} className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${feedbackStyle}`}>
                <input
                  type="radio"
                  name={`study-question-${question.id}`}
                  value={optionIndex}
                  checked={isSelected}
                  disabled={done || quizLoading}
                  onChange={() => setAnswers(current => ({ ...current, [question.id]: optionIndex }))}
                />
                <span>{option}</span>
                {done && isCorrect && <CheckCircle size={16} className="ml-auto shrink-0 text-emerald-700" />}
              </label>;
            })}
          </div>
          {done && <p className="mt-3 text-sm text-slate-600">{question.explanation}</p>}
        </article>)}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" onClick={finishQuiz} disabled={done || quizLoading || questions.some(question => answers[question.id] === undefined)}>
            Submit answers
          </button>
          {done && <p role="status" className="font-semibold text-emerald-700">You scored {score} of {questions.length}.</p>}
        </div>
      </div>}
    </section>

    <section className="panel p-5">
      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold"><Sparkles size={20} className="text-indigo-600" />AI flashcards</h2>
        <p className="mt-1 text-sm text-slate-500">Enter a topic or study notes to create question-and-answer cards for active recall.</p>
      </div>
      <form className="space-y-3" onSubmit={generateFlashcards}>
        <textarea
          className="field min-h-28"
          value={flashcardSource}
          maxLength={6000}
          onChange={event => { setFlashcardSource(event.target.value); setFlashcards([]); }}
          placeholder="For example: lexical ambiguity, pronoun references, and preserving negation in rewrites…"
          required
        />
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-600">
            Number of cards
            <select className="field mt-1" value={flashcardCount} onChange={event => setFlashcardCount(Number(event.target.value))}>
              {[3, 5, 6, 8, 10, 12].map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          <button className="btn flex items-center gap-2" disabled={flashcardLoading || flashcardSource.trim().length < 2}>
            <Sparkles size={16} />{flashcardLoading ? 'Generating…' : 'Generate flashcards'}
          </button>
        </div>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={allowExternalProvider} onChange={event => setAllowExternalProvider(event.target.checked)} />
          <span>Allow sending these notes to the configured remote AI provider. Local Ollama processing does not require this.</span>
        </label>
      </form>

      {flashcardError && <p role="alert" className="mt-3 text-sm text-red-600">{flashcardError}</p>}
      {flashcards.length > 0 && <>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{flashcards.length} flashcards</h3>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700">Generated with {flashcardProvider}</span>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {flashcards.map((card, index) => <button
            type="button"
            className="panel min-h-40 p-5 text-left transition hover:border-indigo-300"
            key={`${index}-${card.front}`}
            onClick={() => setRevealed(current => ({ ...current, [index]: !current[index] }))}
            aria-expanded={Boolean(revealed[index])}
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{revealed[index] ? 'Answer' : `Card ${index + 1} · Question`}</span>
            <span className="mt-3 block font-semibold">{revealed[index] ? card.back : card.front}</span>
            <span className="mt-4 flex items-center gap-1 text-xs text-slate-500">{revealed[index] ? 'Click to hide answer' : 'Click to reveal answer'} <ChevronRight size={14} /></span>
          </button>)}
        </div>
      </>}
    </section>
  </>;
}

export default StudyMode;
