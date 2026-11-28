import { useEffect, useState } from 'react';
import { Loader2, MessageCircle, Plus, Send } from 'lucide-react';
import api from './api';
import { connectChat } from './realtime';

export default function NormalChats() {
  const [chats, setChats] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [content, setContent] = useState('');
  const [originalDraft, setOriginalDraft] = useState(null);
  const [draftSelection, setDraftSelection] = useState(null);
  const [liveAnalysis, setLiveAnalysis] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [dismissedLive, setDismissedLive] = useState(false);
  const [externalConsent, setExternalConsent] = useState(false);
  const [useContext, setUseContext] = useState(true);
  const [review, setReview] = useState(null);
  const [selected, setSelected] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [finalContent, setFinalContent] = useState('');
  const [finalApproved, setFinalApproved] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [sendLoading, setSendLoading] = useState(false);
  const [error, setError] = useState('');
  const [socketStatus, setSocketStatus] = useState('disconnected');

  async function loadChats() {
    try {
      setChats((await api.get('/chats')).data);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not load chats.');
    }
  }

  useEffect(() => {
    loadChats();
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const socket = connectChat(active.id, event => {
      if (event.type === 'message') {
        setMessages(current => current.some(message => message.id === event.id)
          ? current
          : [...current, event]);
      }
    }, setSocketStatus);
    return () => socket.close();
  }, [active?.id]);

  useEffect(() => {
    const draft = content.trim();
    if (!active || draft.length < 3 || dismissedLive || review) {
      setLiveAnalysis(null);
      setLiveLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    setLiveAnalysis(null);
    setLiveLoading(true);
    const timeout = window.setTimeout(async () => {
      try {
        const response = await api.post(`/chats/${active.id}/analysis`, {
          content: draft,
          allow_external_provider: externalConsent,
          use_conversation_context: useContext,
        }, { signal: controller.signal });
        if (!controller.signal.aborted) setLiveAnalysis(response.data);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setLiveAnalysis(null);
          if (requestError.response) {
            setError(requestError.response.data?.detail || 'Live analysis failed.');
          }
        }
      } finally {
        if (!controller.signal.aborted) setLiveLoading(false);
      }
    }, 650);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [content, active?.id, dismissedLive, externalConsent, useContext, review?.review_token]);

  function applyLiveSuggestion(item, option) {
    if (!option.paraphrase) return;
    setOriginalDraft(content);
    setDraftSelection({ item, option });
    setContent(option.paraphrase);
    setLiveAnalysis(null);
    setDismissedLive(true);
  }

  async function openChat(chatId) {
    setError('');
    setReview(null);
    setSelected(null);
    setSuggestion(null);
    setFinalContent('');
    setFinalApproved(false);
    setLiveAnalysis(null);
    setDismissedLive(false);
    setContent('');
    setOriginalDraft(null);
    setDraftSelection(null);
    setExternalConsent(false);
    setUseContext(true);
    try {
      const response = await api.get(`/chats/${chatId}/messages`);
      setMessages(response.data);
      setActive(chats.find(chat => chat.id === chatId) || { id: chatId });
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not open this chat.');
    }
  }

  async function createChat() {
    try {
      const response = await api.post('/chats', { title: 'New conversation' });
      await loadChats();
      setMessages([]);
      setDismissedLive(false);
      setOriginalDraft(null);
      setDraftSelection(null);
      setExternalConsent(false);
      setUseContext(true);
      setActive(response.data);
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not create a chat.');
    }
  }

  async function beginReview() {
    const draft = content.trim();
    if (!active || !draft) return null;
    const originalDraftContent = (originalDraft || draft).trim();
    setReviewLoading(true);
    setError('');
    try {
      const response = await api.post(`/chats/${active.id}/analyze`, {
        content: originalDraftContent,
        allow_external_provider: externalConsent,
        use_conversation_context: useContext,
      });
      setReview(response.data);
      setSelected(draftSelection);
      setSuggestion(null);
      setFinalContent(draft);
      setFinalApproved(!response.data.analysis.needs_clarification && draft === originalDraftContent);
      setLiveAnalysis(null);
      return response.data;
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Message review failed.');
      return null;
    } finally {
      setReviewLoading(false);
    }
  }

  async function chooseInterpretation(item, option) {
    let activeReview = review;
    if (!activeReview) activeReview = await beginReview();
    if (!activeReview || !active) return;
    setSelected({ item, option });
    setSuggestion(null);
    setFinalApproved(false);
    setRewriteLoading(true);
    setError('');
    try {
      const response = await api.post(`/chats/${active.id}/rewrite`, {
        review_token: activeReview.review_token,
        text_span: item.text_span,
        selected_meaning: option.meaning,
        desired_tone: 'conversational',
        allow_external_provider: externalConsent,
        use_conversation_context: useContext,
      });
      if (response.data.success) {
        setSuggestion(response.data);
      } else {
        setError(response.data.message || 'Automatic rewrite is unavailable; edit manually.');
      }
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not rewrite this sentence.');
    } finally {
      setRewriteLoading(false);
    }
  }

  async function confirmSend() {
    if (!review || !active || !finalApproved || !finalContent.trim()) return;
    setSendLoading(true);
    setError('');
    try {
      const response = await api.post(`/chats/${active.id}/confirm`, {
        confirmation_token: review.review_token,
        content: finalContent.trim(),
      });
      setMessages(current => current.some(message => message.id === response.data.id)
        ? current
        : [...current, response.data]);
      setReview(null);
      setSelected(null);
      setSuggestion(null);
      setFinalContent('');
      setFinalApproved(false);
      setContent('');
      setOriginalDraft(null);
      setDraftSelection(null);
      await loadChats();
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Message could not be sent.');
    } finally {
      setSendLoading(false);
    }
  }

  async function cancelReview() {
    if (review && active) {
      try {
        await api.post(`/chats/${active.id}/cancel`, { review_token: review.review_token });
      } catch (requestError) {
        setError(requestError.response?.data?.detail || 'Review cancellation failed; this token will expire shortly.');
      }
    }
    setReview(null);
    setSelected(null);
    setSuggestion(null);
    setFinalContent('');
    setFinalApproved(false);
  }

  function renderRewriteChanges() {
    const sentence = suggestion?.clarified_sentence || '';
    const changes = (suggestion?.changes || []).filter(change => change.replacement);
    if (!changes.length) return sentence;
    const parts = [];
    let cursor = 0;
    changes.forEach((change, index) => {
      const position = sentence.indexOf(change.replacement, cursor);
      if (position < 0) return;
      if (position > cursor) parts.push(sentence.slice(cursor, position));
      parts.push(<mark key={`${position}-${index}`} className="bg-green-200 rounded px-0.5">{change.replacement}</mark>);
      cursor = position + change.replacement.length;
    });
    if (!cursor) return sentence;
    if (cursor < sentence.length) parts.push(sentence.slice(cursor));
    return parts;
  }

  const analysis = review?.analysis;
  return (
    <>
      <div className="flex justify-between items-center mb-5">
        <div>
          <h1 className="text-3xl font-bold">AI Chat</h1>
          <p className="text-slate-500">Analyze and approve each message before it is sent.</p>
        </div>
        <button className="btn flex gap-2" onClick={createChat}><Plus size={18} />New chat</button>
      </div>
      {error && <p role="alert" className="text-red-600 mb-3">{error}</p>}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="panel p-3 space-y-2">
          {chats.map(chat => (
            <button key={chat.id} onClick={() => openChat(chat.id)}
              className={`w-full text-left p-3 rounded-lg ${active?.id === chat.id ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
              <b className="block truncate">{chat.title}</b>
              <span className="text-xs text-slate-500">{chat.message_count} messages</span>
            </button>
          ))}
          {!chats.length && <p className="text-sm text-slate-500 p-3">No chats yet. Create one to begin.</p>}
        </div>
        <div className="panel md:col-span-2 p-4 min-h-[480px] flex flex-col">
          <div className="font-semibold border-b pb-3 flex justify-between">
            <span>Conversation</span><small className="text-slate-500">Live: {socketStatus}</small>
          </div>
          <div className="flex-1 py-4 space-y-3 overflow-auto">
            {messages.map(message => (
              <div key={message.id} className="max-w-[85%] p-3 rounded-xl bg-indigo-100 ml-auto">
                <p>{message.content}</p>
                <small className="text-slate-500">{new Date(message.created_at).toLocaleString()}</small>
              </div>
            ))}
            {!active && <p className="text-slate-400 text-center mt-20">Select or create a conversation.</p>}
          </div>

          {review && (
            <div className="border border-indigo-200 rounded-xl p-4 mb-4 bg-indigo-50 space-y-3">
              <h3 className="font-bold text-lg">Review before sending</h3>
              <div className="space-y-1">
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={useContext} onChange={event => setUseContext(event.target.checked)} />
                  Include recent conversation context when rewriting (uncheck for independent analysis)
                </label>
                <label className="flex gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={externalConsent} onChange={event => setExternalConsent(event.target.checked)} />
                  Allow the configured remote provider to receive this draft and my own prior messages
                </label>
              </div>
              <div><b className="text-sm">Original message</b><p className="bg-white rounded-lg p-3">{review.original_content}</p></div>
              {analysis?.needs_clarification ? (
                analysis.ambiguities.map((item, index) => (
                  <div key={`${item.text_span}-${index}`} className="bg-white rounded-lg p-3">
                    <p className="font-semibold">{item.text_span} · {item.type}</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {item.interpretations.map((option, optionIndex) => (
                        <button key={optionIndex} type="button"
                          className={`text-sm px-3 py-2 rounded-lg border ${selected?.item.text_span === item.text_span && selected.option === option ? 'border-green-500 bg-green-50' : 'border-slate-200 hover:border-indigo-400'}`}
                          onClick={() => chooseInterpretation(item, option)}>
                          {option.label || option.meaning}
                        </button>
                      ))}
                    </div>
                    {selected?.item.text_span === item.text_span && (
                      <p className="mt-2 text-sm text-green-800">
                        Intended meaning: {selected.option.meaning}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-sm text-green-800">No clarification is needed based on this analysis.</p>
              )}
              {rewriteLoading && <p role="status" className="text-sm text-indigo-700 flex gap-2 items-center"><Loader2 size={16} className="animate-spin" />Generating a rewrite…</p>}
              {suggestion && (
                <div className="bg-white rounded-lg p-3 space-y-2">
                  <b className="text-sm">Suggested clarified message</b>
                  <p className="leading-7">{renderRewriteChanges()}</p>
                  <p className="text-xs text-slate-500">Selected meaning: {selected?.option.meaning}</p>
                  <p className="text-xs text-green-800">Review this rewrite; it will not be sent until you approve it.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn" onClick={() => { setFinalContent(suggestion.clarified_sentence); setFinalApproved(true); }}>Use this sentence</button>
                    <button type="button" className="btn" onClick={() => { setFinalContent(suggestion.clarified_sentence); setFinalApproved(false); }}>Edit manually</button>
                    <button type="button" className="btn bg-slate-600" onClick={() => { setSuggestion(null); setFinalApproved(false); }}>Change selected meaning</button>
                    <button type="button" className="btn bg-slate-600" onClick={() => { setFinalContent(review.original_content); setSuggestion(null); setFinalApproved(true); }}>Return to original</button>
                  </div>
                </div>
              )}
              <label className="block font-semibold text-sm">Final message</label>
              <textarea className="field min-h-24" value={finalContent}
                onChange={event => { setFinalContent(event.target.value); setFinalApproved(false); }}
                disabled={sendLoading} />
              {finalContent !== review.original_content && !finalApproved && (
                <button type="button" className="btn" onClick={() => setFinalApproved(true)}>Use edited sentence</button>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn bg-slate-600" onClick={cancelReview} disabled={sendLoading}>Reject / back to edit</button>
                <button type="button" className="btn" onClick={confirmSend}
                  disabled={!finalApproved || !finalContent.trim() || rewriteLoading || sendLoading}>
                  {sendLoading ? 'Sending…' : 'Approve & Send'}
                </button>
              </div>
            </div>
          )}

          {!review && (
            <>
              {active && (
                <div className="space-y-1 mb-2">
                  <label className="flex gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={useContext} onChange={event => setUseContext(event.target.checked)} />
                    Use recent conversation context (turn off to analyze independently)
                  </label>
                  <label className="flex gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={externalConsent} onChange={event => setExternalConsent(event.target.checked)} />
                    Allow a configured remote provider to analyze the draft and my prior messages. Local Ollama does not require this.
                  </label>
                </div>
              )}
              {liveAnalysis?.resolved_interpretation && (
                <p className="text-xs text-green-800 mb-2">
                  Context suggests: {liveAnalysis.resolved_interpretation.label || liveAnalysis.resolved_interpretation.meaning}
                </p>
              )}
              <form onSubmit={event => { event.preventDefault(); beginReview(); }} className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  {!dismissedLive && (liveLoading || liveAnalysis?.needs_clarification) && (
                    <div className="absolute bottom-full left-0 right-0 z-20 mb-2 max-h-72 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 shadow-lg">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-amber-900">Meaning suggestions</p>
                          <p className="mt-1 text-xs text-slate-600">
                            {liveLoading ? 'Checking possible meanings…' : 'Choose an option to replace your draft with a clarified sentence.'}
                          </p>
                        </div>
                        <button type="button" className="text-xs text-slate-600"
                          onClick={() => { setDismissedLive(true); setLiveAnalysis(null); }}>
                          Dismiss
                        </button>
                      </div>
                      {liveAnalysis?.ambiguities.map((item, index) => (
                        <div key={`${item.text_span}-${index}`} className="mt-2 rounded-lg bg-white p-3">
                          <p className="text-sm font-semibold">{item.text_span} · {item.type}</p>
                          <div className="mt-2 space-y-2">
                            {item.interpretations.map((option, optionIndex) => (
                              <button key={optionIndex} type="button"
                                className="block w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-left hover:bg-indigo-100"
                                onClick={() => applyLiveSuggestion(item, option)}>
                                <span className="block text-xs font-semibold text-indigo-900">{option.label || option.meaning}</span>
                                <span className="mt-1 block text-xs text-slate-600">{option.paraphrase}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <input className="field" value={content}
                    onChange={event => {
                      setContent(event.target.value);
                      setOriginalDraft(null);
                      setDraftSelection(null);
                      setSelected(null);
                      setDismissedLive(false);
                    }}
                    placeholder="Write a message…" disabled={!active || reviewLoading} />
                </div>
                <button className="btn flex gap-2 items-center" disabled={!active || !content.trim() || reviewLoading}>
                  {reviewLoading && <Loader2 size={16} className="animate-spin" />}
                  {reviewLoading ? 'Checking…' : 'Review'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </>
  );
}
