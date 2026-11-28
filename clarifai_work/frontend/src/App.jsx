import React,{useEffect,useState} from 'react';
import {Routes,Route,Navigate,Link,useNavigate} from 'react-router-dom';
import {Brain,MessageCircle,BookOpen,FileText,Settings,LogOut,ShieldCheck,Network,Menu,Plus,Send,Upload,CheckCircle,Loader2,RotateCcw} from 'lucide-react';
import api from './api';
import {connectDirectChat} from './realtime';
import NormalChats from './NormalChats';
import Dashboard from './Dashboard';
import StudyMode from './StudyMode';

function Auth({mode}) {
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const nav=useNavigate();
 async function submit(e){e.preventDefault();setError('');try{const r=await api.post(mode==='register'?'/auth/register':'/auth/login',mode==='register'?{name,email,password}:{email,password});if(mode==='register'&&r.data.email_verification_required){setNotice(r.data.email_verification_sent?'Verification email sent. Verify your email, then log in.':'Account created, but email delivery is not available. Contact the administrator.');return;}localStorage.setItem('clarifai_token',r.data.access_token);localStorage.setItem('clarifai_user',JSON.stringify(r.data.user));nav('/');}catch(e){setError(e.response?.data?.detail||'Unable to authenticate. Check the backend and try again.');}}
 return <div className="min-h-screen grid place-items-center p-5"><form onSubmit={submit} className="panel w-full max-w-md p-8 space-y-4"><div className="flex items-center gap-2 text-indigo-700"><Brain/><b className="text-2xl">ClarifAI</b></div><h1 className="text-2xl font-bold">{mode==='register'?'Create your account':'Welcome back'}</h1><p className="text-slate-500">Communication that preserves meaning.</p>{mode==='register'&&<input className="field" placeholder="Full name" value={name} onChange={e=>setName(e.target.value)} required minLength="2"/>}<input className="field" type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required/><input className="field" type="password" placeholder="Password (at least 8 characters)" value={password} onChange={e=>setPassword(e.target.value)} required minLength="8"/>{error&&<p className="text-red-600 text-sm">{error}</p>}{mode==='login'&&error.toLowerCase().includes('verify')&&<button type="button" className="text-sm text-indigo-700" onClick={async()=>{try{const r=await api.post('/auth/resend-verification',{email});setNotice(r.data.message)}catch(e){setNotice('Could not resend verification email.')}}}>Resend verification email</button>}{notice&&<p className="text-green-700 text-sm">{notice}</p>}<button className="btn w-full">{mode==='register'?'Create account':'Log in'}</button>{mode==='login'&&<Link className="block text-sm text-indigo-700 text-center" to="/forgot-password">Forgot password?</Link>}<p className="text-sm text-center">{mode==='register'?'Already registered?':'New to ClarifAI?'} <Link className="text-indigo-700 font-semibold" to={mode==='register'?'/login':'/register'}>{mode==='register'?'Log in':'Create account'}</Link></p></form></div>
}

function ForgotPassword(){const [email,setEmail]=useState(''),[msg,setMsg]=useState('');async function submit(e){e.preventDefault();try{const r=await api.post('/auth/forgot-password',{email});setMsg(r.data.message)}catch(e){setMsg(e.response?.data?.detail||'Could not submit request')}}return <div className="min-h-screen grid place-items-center p-5"><form onSubmit={submit} className="panel w-full max-w-md p-8 space-y-4"><h1 className="text-2xl font-bold">Reset password</h1><p className="text-sm text-slate-500">Enter your account email. If it exists, reset instructions will be sent.</p><input className="field" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Email address" required/><button className="btn w-full">Send reset link</button>{msg&&<p className="text-sm">{msg}</p>}<Link to="/login" className="text-indigo-700 text-sm">Back to login</Link></form></div>}
function ResetPassword(){const [password,setPassword]=useState(''),[msg,setMsg]=useState('');const token=new URLSearchParams(window.location.search).get('token')||'';async function submit(e){e.preventDefault();try{const r=await api.post('/auth/reset-password',{token,new_password:password});setMsg(r.data.message)}catch(e){setMsg(e.response?.data?.detail||'Reset failed')}}return <div className="min-h-screen grid place-items-center p-5"><form onSubmit={submit} className="panel w-full max-w-md p-8 space-y-4"><h1 className="text-2xl font-bold">Choose a new password</h1><input className="field" type="password" minLength="8" maxLength="128" value={password} onChange={e=>setPassword(e.target.value)} placeholder="New password" required/><button className="btn w-full">Update password</button>{msg&&<p className="text-sm">{msg}</p>}<Link to="/login" className="text-indigo-700 text-sm">Back to login</Link></form></div>}

function Protected({children}){return localStorage.getItem('clarifai_token')?children:<Navigate to="/login"/>}
function Shell({children}) {
 const nav=useNavigate();const user=JSON.parse(localStorage.getItem('clarifai_user')||'{}');
 const links=[['Overview','/',Brain],['Chats','/chats',MessageCircle],['Meaning Radar','/analyzer',ShieldCheck],['Semantic Explorer','/semantic',Brain],['MeaningLock','/intents',CheckCircle],['Study Mode','/study',BookOpen],['Documents','/documents',FileText],['Federated Learning','/federated',Network],['Settings','/settings',Settings]];
 return <div className="min-h-screen md:flex"><aside className="md:w-64 bg-white border-r border-slate-200 p-5 md:min-h-screen"><div className="flex gap-2 items-center text-indigo-700 text-xl font-bold mb-8"><Brain/>ClarifAI</div><div className="text-xs uppercase tracking-wider text-slate-400 mb-3">Workspace</div><nav className="space-y-1">{links.map(([n,p,I])=><Link key={p} to={p} className={'flex items-center gap-3 px-3 py-2.5 rounded-xl '+(location.pathname===p?'bg-indigo-50 text-indigo-700 font-semibold':'text-slate-600 hover:bg-slate-50')}><I size={18}/>{n}</Link>)}</nav><div className="mt-10 border-t pt-4"><div className="font-semibold">{user.name||'User'}</div><div className="text-xs text-slate-500 truncate">{user.email}</div><button className="mt-4 text-sm text-slate-600 flex gap-2 items-center" onClick={()=>{localStorage.clear();nav('/login')}}><LogOut size={16}/>Log out</button></div></aside><main className="flex-1 p-4 md:p-8 max-w-7xl">{children}</main></div>
}
function Analyzer(){
 const [text,setText]=useState(''),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 const [choice,setChoice]=useState(null),[consent,setConsent]=useState(false),[saveMessage,setSaveMessage]=useState('');
 const [externalConsent,setExternalConsent]=useState(false),[rewriteBusy,setRewriteBusy]=useState(false),[manualMode,setManualMode]=useState(false),[manualSentence,setManualSentence]=useState('');
 async function run(){setBusy(true);setErr('');setResult(null);setChoice(null);setSaveMessage('');try{setResult((await api.post('/meaning-radar/analyze',{sentence:text,allow_external_provider:externalConsent})).data)}catch(e){setErr(e.response?.data?.detail||'Analysis failed. Please try again.')}finally{setBusy(false)}}
 function clear(){setText('');setResult(null);setChoice(null);setConsent(false);setExternalConsent(false);setErr('');setSaveMessage('');setManualMode(false);setManualSentence('')}
 async function saveCorrection(){if(!choice||!consent)return;setSaveMessage('');try{const r=await api.post('/meaning-radar/corrections',{sentence:text,intended_interpretation:choice.paraphrase,ambiguity_type:choice.type,consent_to_store:true,confirm_anonymized:true});setSaveMessage(r.data.message)}catch(e){setSaveMessage(e.response?.data?.detail||'Could not save this correction.')}}
 async function selectInterpretation(item,option,index,optionIndex){
  const selected={...option,type:item.type,text_span:item.text_span,index,optionIndex};
  setChoice(selected);setManualMode(false);setManualSentence('');setRewriteBusy(true);setErr('');
  try{
   const response=await api.post('/meaning-radar/rewrite',{sentence:text,text_span:item.text_span,selected_meaning:option.meaning,desired_tone:'conversational',allow_external_provider:externalConsent});
   setChoice(current=>current?.index===index&&current?.optionIndex===optionIndex?{...current,rewrite:response.data}:current);
  }catch(e){setChoice(current=>current?.index===index&&current?.optionIndex===optionIndex?{...current,rewriteError:e.response?.data?.detail||'Automatic rewrite failed. Edit manually.'}:current)}
  finally{setRewriteBusy(false)}
 }
 function useRewrite(value){setText(value);setResult(null);setChoice(null);setManualMode(false);setManualSentence('')}
 function renderRadarRewrite(){
  const sentence=choice?.rewrite?.clarified_sentence||'';
  const changes=(choice?.rewrite?.changes||[]).filter(change=>change.replacement);
  if(!changes.length)return sentence;
  const parts=[];let cursor=0;
  changes.forEach((change,index)=>{const position=sentence.indexOf(change.replacement,cursor);if(position<0)return;if(position>cursor)parts.push(sentence.slice(cursor,position));parts.push(<mark key={`${position}-${index}`} className="bg-green-200 rounded px-0.5">{change.replacement}</mark>);cursor=position+change.replacement.length});
  if(!cursor)return sentence;if(cursor<sentence.length)parts.push(sentence.slice(cursor));return parts;
 }
 function highlightedSentence(){
  const spans=(result?.ambiguities||[]).map((item,index)=>({span:item.text_span,index,start:text.indexOf(item.text_span)})).filter(item=>item.start>=0).sort((a,b)=>a.start-b.start);
  const parts=[];let cursor=0;
  spans.forEach(item=>{if(item.start<cursor)return;if(item.start>cursor)parts.push(text.slice(cursor,item.start));parts.push(<mark key={`${item.start}-${item.index}`} className="bg-amber-200 rounded px-0.5">{item.span}</mark>);cursor=item.start+item.span.length});
  if(cursor<text.length)parts.push(text.slice(cursor));return parts;
 }
 return <><div className="flex flex-wrap justify-between gap-3 items-start mb-2"><div><h1 className="text-3xl font-bold">Meaning Radar</h1><p className="text-slate-500 mt-2 mb-5">Check a sentence or paragraph for genuine ambiguity. Your text is analyzed, not saved by default.</p></div><button className="btn bg-slate-600 flex items-center gap-2" disabled={busy||rewriteBusy} onClick={clear}><RotateCcw size={16}/>Clear</button></div>
  <section className="panel p-5 space-y-3"><label htmlFor="meaning-radar-input" className="font-semibold">Sentence or paragraph</label><textarea id="meaning-radar-input" className="field min-h-36" maxLength="10000" value={text} disabled={busy||rewriteBusy} onChange={e=>{setText(e.target.value);setResult(null);setChoice(null);setConsent(false);setSaveMessage('')}} placeholder="Enter English text to analyze (up to 10,000 characters)."/><div className="flex items-center justify-between gap-3 flex-wrap"><span className="text-xs text-slate-500">{text.length}/10,000 characters</span><button className="btn flex items-center gap-2" disabled={busy||rewriteBusy||!text.trim()} onClick={run}>{busy&&<Loader2 size={16} className="animate-spin"/>}{busy?'Analyzing…':'Analyze'}</button></div><label className="flex gap-2 text-xs text-slate-600"><input type="checkbox" checked={externalConsent} onChange={e=>setExternalConsent(e.target.checked)}/>Allow sending this text to the configured remote analysis provider. Local Ollama does not require this.</label><p className="text-xs text-slate-500">The full input is analyzed; it is not saved by default. Remote analysis is disabled until you opt in.</p>{busy&&<p role="status" className="text-sm text-indigo-700">Analyzing the complete text for possible interpretations…</p>}{err&&<p role="alert" className="text-red-600">{err}</p>}</section>
  {result&&<section className="panel p-5 mt-5 space-y-4"><div className="flex justify-between flex-wrap gap-2 items-center"><h2 className="font-bold text-xl">{result.is_ambiguous?'Ambiguity detected':'Analysis results'}</h2><span className="text-xs bg-slate-100 px-3 py-1 rounded-full">{result.provider} · {result.analysis_status}</span></div><p className="text-sm text-slate-700">{result.overall_explanation}</p>    {result.is_ambiguous?<><div className="rounded-xl bg-slate-50 p-4 leading-8"><b className="text-sm block mb-1">Highlighted text</b>{highlightedSentence()}</div><div className="text-sm text-slate-600">{result.ambiguity_count} possible ambiguity{result.ambiguity_count===1?'':'ies'} found.</div>{result.ambiguities.map((item,index)=><article key={`${item.text_span}-${index}`} className="border border-slate-200 rounded-xl p-4 space-y-3"><div className="flex flex-wrap gap-2 items-center"><span className="font-semibold">“{item.text_span}”</span><span className="text-xs rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-1">{item.type}</span></div><p className="text-sm text-slate-600">Phrase: {item.word_or_phrase}</p><fieldset className="space-y-2"><legend className="text-sm font-semibold">Which interpretation did you intend?</legend>{item.interpretations.map((option,optionIndex)=><label key={optionIndex} className="flex gap-3 items-start p-3 border rounded-lg cursor-pointer hover:bg-slate-50"><input type="radio" name={`interpretation-${index}`} disabled={rewriteBusy} checked={choice?.index===index&&choice?.optionIndex===optionIndex} onChange={()=>selectInterpretation(item,option,index,optionIndex)}/><span className="text-sm"><b>{option.label||option.meaning}</b><span className="block text-slate-600 mt-1">{option.meaning}</span><span className="block text-slate-500 mt-1">Example: {option.paraphrase}</span></span></label>)}</fieldset><p className="text-xs text-slate-500">Confidence estimate: {Math.round(item.confidence*100)}% · {result.confidence_notice}</p></article>)}
   {choice&&<div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3"><h3 className="font-semibold">Suggested clarified sentence</h3>{rewriteBusy?<p role="status" className="text-sm">Generating a context-preserving rewrite…</p>:choice.rewrite?.success?<><p className="mt-2 text-sm leading-7">{renderRadarRewrite()}</p><p className="text-xs text-slate-600">Your sentence has been clarified. Review changes before using it.</p><div className="flex flex-wrap gap-2"><button className="btn" onClick={()=>useRewrite(choice.rewrite.clarified_sentence)}>Use this sentence</button><button className="btn" onClick={()=>{setManualSentence(choice.rewrite.clarified_sentence);setManualMode(true)}}>Edit manually</button><button className="btn bg-slate-600" onClick={()=>{setChoice(null);setManualMode(false)}}>Change selected meaning</button><button className="btn bg-slate-600" onClick={()=>useRewrite(text)}>Return to original</button></div></>:<><p className="text-sm text-amber-800">{choice.rewrite?.message||choice.rewriteError||'Automatic rewrite unavailable. Please edit manually.'}</p><button className="btn" onClick={()=>{setManualSentence(text);setManualMode(true)}}>Edit manually</button><button className="btn bg-slate-600" onClick={()=>setChoice(null)}>Change selected meaning</button></>}
    {manualMode&&<div className="space-y-2"><textarea className="field min-h-24" value={manualSentence} onChange={e=>setManualSentence(e.target.value)}/><button className="btn" disabled={!manualSentence.trim()} onClick={()=>useRewrite(manualSentence.trim())}>Use edited sentence</button></div>}</div>}
   {result.clarification_question&&<p className="text-sm text-indigo-800">{result.clarification_question}</p>}
   {choice&&<div className="border-t pt-4 space-y-3"><label className="flex gap-2 items-start text-sm text-slate-700"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>With my consent, save this correction to the anonymized training dataset. I confirm that the text contains no personal or identifying details; email addresses, URLs, and phone numbers will be redacted. Nothing is stored unless I check this box and save.</span></label><button className="btn" disabled={!consent} onClick={saveCorrection}>Save correction for reviewed training</button>{saveMessage&&<p role="status" className="text-sm text-slate-600">{saveMessage}</p>}</div>}
  </>:<p className="rounded-xl bg-emerald-50 text-emerald-800 p-4 font-medium">No significant ambiguity detected in this sentence.</p>}{result.analysis_status==='fallback'&&<p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-3">LLM analysis is not configured or unavailable. This limited local fallback has lower reasoning ability and may miss ambiguities; it is not equivalent to LLM analysis.</p>}</section>}
 </>}

function PrivateChats() {
  const [chats, setChats] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [content, setContent] = useState('');
  const [originalDraft, setOriginalDraft] = useState(null);
  const [draftSelection, setDraftSelection] = useState(null);
  const [review, setReview] = useState(null);
  const [clarified, setClarified] = useState('');
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [socket, setSocket] = useState(null);
  const [status, setStatus] = useState('disconnected');
  const [err, setErr] = useState('');
  const [me, setMe] = useState(null);
  const [liveAnalysis, setLiveAnalysis] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [selectedAmbiguities, setSelectedAmbiguities] = useState({});
  const [dismissedLive, setDismissedLive] = useState(false);
  const [externalConsent, setExternalConsent] = useState(false);
  const [useConversationContext, setUseConversationContext] = useState(true);
  const [rewriteSuggestion, setRewriteSuggestion] = useState(null);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [finalApproved, setFinalApproved] = useState(false);

  async function load() {
    try {
      setChats((await api.get('/direct-chats')).data);
    } catch {
      setErr('Could not load private conversations.');
    }
  }

  useEffect(() => {
    load();
    api.get('/me').then(r => setMe(r.data)).catch(() => {});
    return () => socket?.close();
  }, []);

  useEffect(() => {
    const draft = content.trim();
    if (!active || !draft || draft.length < 3 || dismissedLive || review) {
      setLiveAnalysis(null);
      setLiveLoading(false);
      return;
    }

    const controller = new AbortController();
    setLiveAnalysis(null);
    setLiveLoading(true);
    const timeout = window.setTimeout(async () => {
      try {
        const r = await api.post(`/direct-chats/${active.id}/analysis`, {
          content: draft,
          allow_external_provider: externalConsent,
          use_conversation_context: useConversationContext
        }, { signal: controller.signal });
        if (!controller.signal.aborted) setLiveAnalysis(r.data);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setLiveAnalysis(null);
          if (requestError.response) setErr(requestError.response.data?.detail || 'Live analysis failed.');
        }
      } finally {
        if (!controller.signal.aborted) setLiveLoading(false);
      }
    }, 700);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [content, active?.id, dismissedLive, externalConsent, useConversationContext, messages, review?.confirmation_token]);

  async function chooseInterpretation(item, option) {
    if (!active) return;
    let activeReview = review;
    if (!activeReview) activeReview = await beginReview();
    if (!activeReview) return;
    setRewriteLoading(true);
    setRewriteSuggestion(null);
    setFinalApproved(false);
    setSelectedAmbiguities(old => ({
      ...old,
      [item.text_span]: option
    }));
    try {
      const r = await api.post(`/direct-chats/${active.id}/rewrite`, {
        review_token: activeReview.confirmation_token,
        text_span: item.text_span,
        selected_meaning: option.meaning,
        desired_tone: 'conversational',
        allow_external_provider: externalConsent,
        use_conversation_context: useConversationContext
      });
      if (r.data.success) setRewriteSuggestion(r.data);
      else setErr(r.data.message || 'Automatic rewrite is unavailable. Edit manually.');
    } catch (e) {
      setErr(e.response?.data?.detail || 'Could not rewrite this ambiguity.');
    } finally {
      setRewriteLoading(false);
    }
  }

  function applyLiveSuggestion(item, option) {
    if (!option.paraphrase) return;
    setOriginalDraft(content);
    setDraftSelection({ item, option });
    setContent(option.paraphrase);
    setLiveAnalysis(null);
    setDismissedLive(true);
  }

  async function findUsers(e) {
    e.preventDefault();
    if (search.trim().length < 2) return;
    try {
      setResults((await api.get(
        `/users/search?q=${encodeURIComponent(search.trim())}`
      )).data);
      setErr('');
    } catch {
      setErr('User search failed.');
    }
  }

  async function openChat(id, person) {
    try {
      setReview(null);
      setClarified('');
      setFinalApproved(false);
      setRewriteSuggestion(null);
      setContent('');
      setOriginalDraft(null);
      setDraftSelection(null);
      setLiveAnalysis(null);
      setSelectedAmbiguities({});
      setDismissedLive(false);
      setExternalConsent(false);
      setUseConversationContext(true);
      socket?.close();
      setActive({ id, person });
      setMessages(
        (await api.get(`/direct-chats/${id}/messages`)).data
      );

      const ws = connectDirectChat(
        id,
        event => {
          if (event.type === 'message') {
            setMessages(old =>
              old.some(m => m.id === event.id) ? old : [...old, event]
            );
          }
          if (event.type === 'error') setErr(event.detail);
        },
        setStatus
      );

      setSocket(ws);
      setErr('');
    } catch {
      setErr('Could not open this conversation.');
    }
  }

  async function startChat(person) {
    try {
      const r = await api.post('/direct-chats', {
        target_user_id: person.id
      });
      await load();
      setResults([]);
      setSearch('');
      await openChat(r.data.id, r.data.user);
    } catch {
      setErr('Could not start private conversation.');
    }
  }

  async function beginReview() {
    const message = content.trim();
    if (!message || !active) return null;
    const originalMessage = (originalDraft || message).trim();
    try {
      setAnalysisLoading(true);
      setErr('');
      const r = await api.post(
        `/direct-chats/${active.id}/analyze`,
        {
          content: originalMessage,
          allow_external_provider: externalConsent,
          use_conversation_context: useConversationContext
        }
      );
      setReview(r.data);
      setClarified(message);
      setFinalApproved(!r.data.analysis.needs_clarification && message === originalMessage);
      setSelectedAmbiguities(draftSelection
        ? { [draftSelection.item.text_span]: draftSelection.option }
        : {});
      setRewriteSuggestion(null);
      setLiveAnalysis(null);
      return r.data;
    } catch (e) {
      setErr(e.response?.data?.detail || 'Message analysis failed.');
      return null;
    } finally {
      setAnalysisLoading(false);
    }
  }

  async function analyzeDraft(e) {
    e.preventDefault();
    await beginReview();
  }

async function confirmSend() {
  if (!review || !active || !finalApproved || !clarified.trim()) return;

  try {
    setConfirmLoading(true);
    setErr('');

    const r = await api.post(
      `/direct-chats/${active.id}/confirm`,
      {
        confirmation_token: review.confirmation_token,
        content: clarified.trim()
      }
    );

    setMessages(old =>
      old.some(m => m.id === r.data.id) ? old : [...old, r.data]
    );

    setContent('');
    setOriginalDraft(null);
    setDraftSelection(null);
    setReview(null);
    setClarified('');
    setLiveAnalysis(null);
    setRewriteSuggestion(null);
    setFinalApproved(false);
    setSelectedAmbiguities({});
    await load();
  } catch (e) {
    setErr(e.response?.data?.detail || 'Message could not be sent.');
  } finally {
    setConfirmLoading(false);
  }
}

async function cancelReview() {
  if (review && active) {
    try {
      await api.post(`/direct-chats/${active.id}/cancel`, {
        review_token: review.confirmation_token
      });
    } catch (requestError) {
      setErr(requestError.response?.data?.detail || 'Review cancellation failed; this token will expire shortly.');
    }
  }
  setReview(null);
  setClarified('');
  setRewriteSuggestion(null);
  setFinalApproved(false);
}

  function renderRewriteSuggestion() {
    const sentence = rewriteSuggestion?.clarified_sentence || '';
    const changes = (rewriteSuggestion?.changes || []).filter(change => change.replacement);
    if (!changes.length) return sentence;
    const parts = [];
    let cursor = 0;
    changes.forEach((change, index) => {
      const position = sentence.indexOf(change.replacement, cursor);
      if (position < 0) return;
      if (position > cursor) parts.push(sentence.slice(cursor, position));
      parts.push(
        <mark key={`${position}-${index}`} className="bg-green-200 rounded px-0.5">
          {change.replacement}
        </mark>
      );
      cursor = position + change.replacement.length;
    });
    if (!cursor) return sentence;
    if (cursor < sentence.length) parts.push(sentence.slice(cursor));
    return parts;
  }

  return (
    <>
      <h1 className="text-3xl font-bold mb-2">Private Chat</h1>
      <p className="text-slate-500 mb-5">
        Find ClarifAI users and chat privately in real time.
      </p>

      {err && <p className="text-red-600 mb-3">{err}</p>}

      <div className="grid md:grid-cols-3 gap-4">
        <div className="panel p-4 space-y-4">
          <form onSubmit={findUsers} className="space-y-2">
            <input
              className="field"
              placeholder="Search name or email"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <button className="btn w-full" type="submit">
              Search users
            </button>
          </form>

          {results.map(person => (
            <button
              key={person.id}
              onClick={() => startChat(person)}
              className="w-full text-left p-3 rounded-lg hover:bg-indigo-50"
            >
              <b className="block">{person.name}</b>
              <span className="text-xs text-slate-500">
                {person.email}
              </span>
            </button>
          ))}

          <hr />

          <h2 className="font-bold">Your conversations</h2>

          {chats.map(chat => (
            <button
              key={chat.id}
              onClick={() => openChat(chat.id, chat.user)}
              className={
                'w-full text-left p-3 rounded-lg ' +
                (active?.id === chat.id
                  ? 'bg-indigo-50'
                  : 'hover:bg-slate-50')
              }
            >
              <b className="block">{chat.user.name}</b>
              <span className="text-xs text-slate-500">
                {chat.last_message || chat.user.email}
              </span>
            </button>
          ))}

          {!chats.length && (
            <p className="text-sm text-slate-500">
              No private conversations yet.
            </p>
          )}
        </div>

        <div className="panel md:col-span-2 p-4 min-h-[480px] flex flex-col">
          <div className="font-semibold border-b pb-3 flex justify-between">
            <span>{active?.person?.name || 'Select a conversation'}</span>
            <small className="text-slate-500">Live: {status}</small>
          </div>

          <div className="flex-1 py-4 space-y-3 overflow-auto">
            {messages.map(m => (
              <div
                key={m.id}
                className={
                  'max-w-[85%] p-3 rounded-xl ' +
                  (m.sender_id === me?.id
                    ? 'bg-indigo-100 ml-auto'
                    : 'bg-slate-100')
                }
              >
                <p>{m.content}</p>
                <small className="text-slate-500">
                  {new Date(m.created_at).toLocaleString()}
                </small>
              </div>
            ))}

            {!active && (
              <p className="text-slate-400 text-center mt-20">
                Search for a user or select a conversation.
              </p>
            )}
          </div>

                    {review && (
            <div className="border border-indigo-200 rounded-xl p-4 mb-4 bg-indigo-50">
              <h3 className="font-bold text-lg mb-2">
                ClarifAI Message Review
              </h3>
              <div className="space-y-1 mb-3">
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={useConversationContext} onChange={e => setUseConversationContext(e.target.checked)} />
                  Include recent conversation context when rewriting (uncheck for independent analysis)
                </label>
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={externalConsent} onChange={e => setExternalConsent(e.target.checked)} />
                  Allow the configured remote provider to receive this draft and your own prior messages
                </label>
              </div>

              <p className="text-sm text-slate-600 mb-3">
                Original message:
              </p>

              <p className="bg-white rounded-lg p-3 mb-4">
                {review.original_content}
              </p>

              {review.analysis?.needs_clarification ? (
                <div className="mb-4 space-y-3">
                  <h4 className="font-semibold">Which meaning did you intend?</h4>

                  {review.analysis.ambiguities.map((item, index) => (
                    <div key={index} className="bg-white rounded-lg p-3">
                      <p className="font-semibold">
                        {item.text_span} · {item.type}
                      </p>

                      <ul className="list-disc pl-5 mt-2 text-sm">
                        {item.interpretations.map((option, i) => (
                          <li key={i}>{option.label || option.meaning} — {option.paraphrase}</li>
                        ))}
                      </ul>
                      {selectedAmbiguities[item.text_span] && (
                        <p className="mt-2 text-sm text-green-800">
                          Intended meaning: {selectedAmbiguities[item.text_span].meaning}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 mt-3">
                        {item.interpretations.map((option, i) => {
                          const selected = selectedAmbiguities[item.text_span] === option;
                          return (
                            <button
                              type="button"
                              key={i}
                              className={
                                'text-sm px-3 py-2 rounded-lg border ' +
                                (selected
                                  ? 'border-green-500 bg-green-50 text-green-800'
                                  : 'border-slate-200 bg-white hover:border-indigo-400')
                              }
                              onClick={() => chooseInterpretation(item, option)}
                            >
                              {selected ? 'Selected: ' : ''}{option.label || option.meaning}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : review.analysis?.resolved_interpretation ? (
                <p className="text-sm text-green-700 mb-4">
                  Context suggests {review.analysis.resolved_interpretation.label || review.analysis.resolved_interpretation.meaning}.
                </p>
              ) : (
                <p className="text-sm text-green-700 mb-4">
                  No significant ambiguity detected in this message.
                </p>
              )}

              {rewriteLoading && (
                <p role="status" className="text-sm text-indigo-700">Generating a clarified sentence…</p>
              )}
              {rewriteSuggestion && (
                <div className="bg-white rounded-lg p-3 mb-4 space-y-2">
                  <b className="text-sm">Suggested clarified message</b>
                  <p className="leading-7">{renderRewriteSuggestion()}</p>
                  <p className="text-sm">Selected meaning: {selectedAmbiguities[Object.keys(selectedAmbiguities).slice(-1)[0]]?.meaning}</p>
                  <p className="text-xs text-green-800">Your sentence has been clarified. Review before using it.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn" onClick={() => {
                      setClarified(rewriteSuggestion.clarified_sentence);
                      setFinalApproved(true);
                    }}>Use this sentence</button>
                    <button type="button" className="btn" onClick={() => {
                      setClarified(rewriteSuggestion.clarified_sentence);
                      setFinalApproved(false);
                    }}>Edit manually</button>
                    <button type="button" className="btn bg-slate-600" onClick={() => {
                      setRewriteSuggestion(null);
                      setClarified(review.original_content);
                      setFinalApproved(false);
                    }}>Change selected meaning</button>
                    <button type="button" className="btn bg-slate-600" onClick={() => {
                      setRewriteSuggestion(null);
                      setClarified(review.original_content);
                      setFinalApproved(true);
                    }}>Return to original</button>
                  </div>
                </div>
              )}

              <label className="block font-semibold mb-2">
                Final message
              </label>

              <textarea
                className="field w-full min-h-[100px]"
                value={clarified}
                onChange={e => {
                  setClarified(e.target.value);
                  setFinalApproved(false);
                }}
                placeholder="Write the exact meaning you want the receiver to understand..."
              />

              <p className="text-xs text-slate-500 mt-2 mb-3">
                Check the final wording carefully. The receiver will see this
                confirmed message.
              </p>
              {clarified !== review.original_content && !finalApproved && (
                <button type="button" className="btn mb-3" onClick={() => setFinalApproved(true)}>
                  Use edited sentence
                </button>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={cancelReview}
                  disabled={confirmLoading}
                >
                  Back to edit
                </button>

                <button
                  type="button"
                  className="btn"
                  onClick={confirmSend}
                  disabled={!finalApproved || !clarified.trim() || confirmLoading || rewriteLoading}
                >
                  {confirmLoading ? 'Sending...' : 'Confirm & Send'}
                </button>
              </div>
            </div>
          )}

          {!review && (
            <>
              {liveAnalysis?.resolved_interpretation && (
                <p className="text-xs text-green-800 mb-2">
                  Context suggests {liveAnalysis.resolved_interpretation.label || liveAnalysis.resolved_interpretation.meaning}
                </p>
              )}
            <form onSubmit={analyzeDraft} className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                {!dismissedLive && (liveLoading || liveAnalysis?.needs_clarification) && (
                  <div className="absolute bottom-full left-0 right-0 z-20 mb-2 max-h-72 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 shadow-lg">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-amber-900">Meaning suggestions</p>
                        <p className="mt-1 text-xs text-slate-600">
                          {liveLoading ? 'Checking possible meanings...' : 'Choose an option to replace your draft with a clarified sentence.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="text-xs text-slate-600"
                        onClick={() => {
                          setDismissedLive(true);
                          setLiveAnalysis(null);
                        }}
                      >
                        Dismiss
                      </button>
                    </div>
                    {liveAnalysis?.ambiguities.map((item, index) => (
                      <div key={`${item.text_span}-${index}`} className="mt-2 rounded-lg bg-white p-3">
                        <p className="text-sm font-semibold">{item.text_span} · {item.type}</p>
                        <div className="mt-2 space-y-2">
                          {item.interpretations.map((option, optionIndex) => (
                            <button
                              type="button"
                              key={optionIndex}
                              className="block w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-left hover:bg-indigo-100"
                              onClick={() => applyLiveSuggestion(item, option)}
                            >
                              <span className="block text-xs font-semibold text-indigo-900">
                                {option.label || option.meaning}
                              </span>
                              <span className="mt-1 block text-xs text-slate-600">
                                {option.paraphrase}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  className="field"
                  value={content}
                  onChange={e => {
                    setContent(e.target.value);
                    setOriginalDraft(null);
                    setDraftSelection(null);
                    setSelectedAmbiguities({});
                    setDismissedLive(false);
                  }}
                  placeholder="Write a private message..."
                  disabled={!active || analysisLoading}
                />
              </div>

              <button
                className="btn"
                type="submit"
                disabled={!active || !content.trim() || analysisLoading}
              >
                {analysisLoading ? 'Checking...' : 'Review & Clarify'}
              </button>
            </form>
            <div className="space-y-1 mt-2">
              <label className="flex gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={useConversationContext} onChange={e => setUseConversationContext(e.target.checked)} />
                Use recent conversation context (turn off to analyze independently)
              </label>
              <label className="flex gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={externalConsent} onChange={e => setExternalConsent(e.target.checked)} />
                Allow a remote provider to receive this draft and your own prior messages. Local Ollama does not require this.
              </label>
            </div>
            </>
          )}        </div>
      </div>
    </>
  );
}

function Chats() {
  const [tab, setTab] = useState('ai');

  return (
    <>
      <div className="flex gap-2 mb-5">
        <button
          className="btn"
          onClick={() => setTab('ai')}
        >
          AI Chat
        </button>
        <button
          className="btn"
          onClick={() => setTab('private')}
        >
          Private Chat
        </button>
      </div>

      {tab === 'ai' ? <NormalChats /> : <PrivateChats />}
    </>
  );
}
function Intents(){const [original,setOriginal]=useState(''),[meaning,setMeaning]=useState(''),[items,setItems]=useState([]),[msg,setMsg]=useState('');async function load(){setItems((await api.get('/intents')).data)}useEffect(()=>{load()},[]);async function save(e){e.preventDefault();await api.post('/intents',{original_text:original,intended_meaning:meaning,structured_data:{subject:'',object:'',action:'',constraints:[]},approved:true});setOriginal('');setMeaning('');setMsg('Intent Passport saved.');load()}return <><h1 className="text-3xl font-bold mb-2">MeaningLock / Intent Passport</h1><p className="text-slate-500 mb-6">Record the meaning you confirm. This is a user-approved reference, not an automatic interpretation.</p><form onSubmit={save} className="panel p-5 space-y-3"><input className="field" placeholder="Original sentence" value={original} onChange={e=>setOriginal(e.target.value)} required/><textarea className="field" placeholder="What you intend to communicate" value={meaning} onChange={e=>setMeaning(e.target.value)} required/><button className="btn">Save approved intent</button>{msg&&<p className="text-green-700">{msg}</p>}</form><h2 className="font-bold text-xl mt-7 mb-3">Saved passports</h2><div className="space-y-3">{items.map(x=><div className="panel p-4" key={x.id}><p className="text-xs text-slate-500">Passport #{x.id} · {x.approved?'Approved':'Not approved'}</p><p className="font-semibold mt-2">{x.original_text}</p><p className="text-slate-600 mt-1">{x.intended_meaning}</p></div>)}</div></>}
function Documents(){const [file,setFile]=useState(null),[docs,setDocs]=useState([]),[doc,setDoc]=useState(null),[question,setQuestion]=useState(''),[answer,setAnswer]=useState(null),[msg,setMsg]=useState('');async function load(){setDocs((await api.get('/documents')).data)}useEffect(()=>{load()},[]);async function upload(e){e.preventDefault();if(!file)return;let f=new FormData();f.append('file',file);try{let r=await api.post('/documents',f,{headers:{'Content-Type':'multipart/form-data'}});setMsg(`Uploaded ${r.data.filename} (${r.data.characters} extracted characters).`);setFile(null);load()}catch(e){setMsg(e.response?.data?.detail||'Upload failed')}}async function ask(e){e.preventDefault();await api.post(`/documents/${doc}/index`);setAnswer((await api.post(`/documents/${doc}/rag`,{content:question})).data)}return <><h1 className="text-3xl font-bold">Document Understanding</h1><p className="text-slate-500 mt-1 mb-5">Upload a PDF, retrieve relevant passages, and generate a cited answer using only document evidence. Configure an LLM API key for generated answers.</p><form className="panel p-5 flex flex-wrap gap-3 items-center" onSubmit={upload}><input type="file" accept="application/pdf" onChange={e=>setFile(e.target.files[0])}/><button className="btn" disabled={!file}><Upload size={16} className="inline mr-2"/>Upload PDF</button>{msg&&<p className="text-sm">{msg}</p>}</form><div className="grid md:grid-cols-2 gap-4 mt-5"><div className="panel p-4"><h2 className="font-bold mb-3">Your documents</h2>{docs.map(d=><button key={d.id} onClick={()=>{setDoc(d.id);setAnswer(null)}} className={'block w-full text-left p-3 rounded-lg mb-1 '+(doc===d.id?'bg-indigo-50':'hover:bg-slate-50')}>{d.filename}<small className="block text-slate-500">{d.characters} characters</small></button>)}</div><div className="panel p-4"><h2 className="font-bold mb-3">Ask this document</h2><form onSubmit={ask} className="space-y-3"><input className="field" placeholder="Ask a question about the selected PDF" value={question} onChange={e=>setQuestion(e.target.value)}/><button className="btn" disabled={!doc||!question.trim()}>Ask document</button></form>{answer&&<div className="mt-4 whitespace-pre-wrap text-sm"><b>Answer</b><p className="mt-2">{answer.answer}</p><p className="text-xs text-slate-500 mt-3">Method: {answer.generation_method||'extractive'} · Language: {answer.answer_language||'English'}</p><p className="text-xs text-slate-500">Citations: {(answer.citations||[]).map(c=>`p.${c.page}`).join(', ')||'None'}</p><p className="text-xs text-slate-500 mt-2">{answer.notice||'Grounded retrieval'}</p></div>}</div></div></>}
function Federated(){const [opt,setOpt]=useState(false),[result,setResult]=useState(null),[msg,setMsg]=useState('');useEffect(()=>{api.get('/me').then(r=>setOpt(r.data.fl_opt_in))},[]);async function consent(v){setOpt(v);await api.post('/federated/consent',{opt_in:v});setMsg(v?'Opt-in saved.':'You have opted out of future simulated participation.')}async function run(){try{setResult((await api.post('/federated/secure-dp-demo')).data)}catch(e){setMsg(e.response?.data?.detail||'Could not run round')}}return <><h1 className="text-3xl font-bold">Federated Learning</h1><p className="text-slate-500 mt-1 mb-5">Privacy-preserving learning research demonstration.</p><div className="panel p-5 space-y-4"><div className="flex justify-between items-center"><div><b>Participation consent</b><p className="text-sm text-slate-500">Opt in before running the demonstration.</p></div><input type="checkbox" checked={opt} onChange={e=>consent(e.target.checked)}/></div><div className="bg-amber-50 text-amber-900 p-3 rounded-lg text-sm">This demo uses pairwise masking plus client-side clipping and Gaussian noise. It illustrates secure aggregation and differential privacy; it is not audited SecAgg+ and does not provide a production privacy guarantee.</div><button className="btn" disabled={!opt} onClick={run}>Run secure aggregation + DP demo round</button>{msg&&<p className="text-sm">{msg}</p>}{result&&<pre className="bg-slate-950 text-green-300 rounded-xl p-4 text-xs overflow-auto">{JSON.stringify(result,null,2)}</pre>}</div></>}

function SemanticExplorer(){const [a,setA]=useState('Please send the report today.'),[b,setB]=useState('Please deliver the document before the end of today.'),[alpha,setAlpha]=useState(.5),[result,setResult]=useState(null),[validation,setValidation]=useState(null),[err,setErr]=useState('');async function validate(){setErr('');try{setValidation((await api.post('/ai/semantic-validate',{original:a,candidate:b,language:'English'})).data)}catch(e){setErr(e.response?.data?.detail||'Install multilingual AI dependencies to enable validation.')}}async function run(){setErr('');try{setResult((await api.post('/semantic/steer',{original:a,target:b,alpha})).data)}catch(e){setErr(e.response?.data?.detail||'Install optional AI dependencies to enable embeddings.')}}return <><h1 className="text-3xl font-bold mb-2">Semantic Explorer</h1><p className="text-slate-500 mb-5">Inspect real sentence embeddings and controlled vector interpolation.</p><div className="panel p-5 space-y-3"><textarea className="field" value={a} onChange={e=>setA(e.target.value)}/><textarea className="field" value={b} onChange={e=>setB(e.target.value)}/><label className="block text-sm">Steering strength α: {alpha.toFixed(2)}<input className="w-full" type="range" min="0" max="1" step=".05" value={alpha} onChange={e=>setAlpha(Number(e.target.value))}/></label><div className="flex gap-2 flex-wrap"><button className="btn" onClick={run}>Run embedding experiment</button><button className="btn" onClick={validate}>Validate meaning preservation</button></div>{validation&&<div className="bg-emerald-50 rounded-xl p-4 text-sm"><b>Semantic validation: {validation.likely_preserved?'Likely preserved':'Review required'}</b><p>Similarity: {validation.similarity}</p><p>{validation.notice}</p><ul className="list-disc ml-5">{validation.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}{err&&<p className="text-red-600">{err}</p>}{result&&<div className="bg-slate-50 rounded-xl p-4 text-sm"><p>Similarity to original: <b>{result.similarity_to_original.toFixed(4)}</b></p><p>Similarity to target: <b>{result.similarity_to_target.toFixed(4)}</b></p><p className="text-slate-500 mt-3">{result.warning}</p></div>}</div></>}

function SettingsPage(){const [lang,setLang]=useState('English'),[style,setStyle]=useState('balanced'),[msg,setMsg]=useState('');useEffect(()=>{api.get('/me').then(r=>{setLang(r.data.preferred_language);setStyle(r.data.explanation_style)})},[]);async function save(){await api.patch('/me/preferences',{preferred_language:lang,explanation_style:style});setMsg('Preferences saved.')}return <><h1 className="text-3xl font-bold mb-5">Settings</h1><div className="panel p-5 max-w-xl space-y-4"><label className="block">Preferred language<select className="field mt-1" value={lang} onChange={e=>setLang(e.target.value)}>{['English','Kannada','Hindi','Tamil','Telugu','Malayalam'].map(x=><option>{x}</option>)}</select></label><label className="block">Explanation style<select className="field mt-1" value={style} onChange={e=>setStyle(e.target.value)}><option value="concise">Concise</option><option value="balanced">Balanced</option><option value="detailed">Detailed</option></select></label><button className="btn" onClick={save}>Save preferences</button>{msg&&<p className="text-green-700">{msg}</p>}<p className="text-xs text-slate-500">Language selection is stored as a preference; full multilingual model quality is not implied.</p></div></>}
export default function App(){return <Routes><Route path="/login" element={<Auth mode="login"/>}/><Route path="/register" element={<Auth mode="register"/>}/><Route path="/forgot-password" element={<ForgotPassword/>}/><Route path="/reset-password" element={<ResetPassword/>}/><Route path="*" element={<Protected><Shell><Routes><Route path="/" element={<Dashboard/>}/><Route path="/chats" element={<Chats/>}/><Route path="/analyzer" element={<Analyzer/>}/><Route path="/semantic" element={<SemanticExplorer/>}/><Route path="/intents" element={<Intents/>}/><Route path="/study" element={<StudyMode/>}/><Route path="/documents" element={<Documents/>}/><Route path="/federated" element={<Federated/>}/><Route path="/settings" element={<SettingsPage/>}/></Routes></Shell></Protected>}/></Routes>}
