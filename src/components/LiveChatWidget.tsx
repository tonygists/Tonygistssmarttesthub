import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, 
  X, 
  Send, 
  Loader, 
  Mail, 
  Sparkles, 
  CheckCircle, 
  User, 
  Bot, 
  UserCheck, 
  ArrowRight,
  Wifi
} from 'lucide-react';
import { 
  collection, 
  getDocs, 
  addDoc, 
  setDoc, 
  doc, 
  onSnapshot, 
  updateDoc, 
  arrayUnion,
  db 
} from '../firebase';
import { CBTUser } from '../types';

interface LiveChatWidgetProps {
  currentUser?: CBTUser | null;
}

interface Message {
  sender: 'user' | 'ai' | 'admin';
  text: string;
  time: string;
  senderName: string;
}

export default function LiveChatWidget({ currentUser }: LiveChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<'live' | 'inquiry'>('live');
  
  // Guest Identity
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [isIdentitySet, setIsIdentitySet] = useState(false);

  // Chat parameters
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);

  // Inquiry Form
  const [inquiryName, setInquiryName] = useState('');
  const [inquiryEmail, setInquiryEmail] = useState('');
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [inquirySuccess, setInquirySuccess] = useState('');
  const [inquiryLoading, setInquiryLoading] = useState(false);

  // AI Knowledge Q&A
  const [trainedQA, setTrainedQA] = useState<any[]>([]);

  const messageEndRef = useRef<HTMLDivElement>(null);

  // Prefill identity if user is logged in
  useEffect(() => {
    if (currentUser) {
      setGuestName(currentUser.name);
      setGuestEmail(currentUser.email);
      setInquiryName(currentUser.name);
      setInquiryEmail(currentUser.email);
      setIsIdentitySet(true);
      
      const generatedChatId = `student-${currentUser.uid}`;
      setChatId(generatedChatId);
      // Preload in memory without writing to Firestore until user actually messages
      setMessages([
        {
          sender: 'ai',
          text: `Hello ${currentUser.name}! Welcome to Tonygists Smart Test Hub Support. Ask our assistant anything or message an admin in real-time.`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          senderName: 'Tonygists AI'
        }
      ]);
    } else {
      setIsIdentitySet(false);
      setChatId(null);
      setMessages([
        {
          sender: 'ai',
          text: "Hi there! Welcome to TonyGists Smart Test Hub Support. Feel free to ask me anything or drop an official inquiry under the 'Drop Inquiry' tab!",
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          senderName: 'Tonygists AI'
        }
      ]);
    }
  }, [currentUser]);

  // Load knowledge base Q&A ONLY when user actually opens the chat widget (saves unnecessary Firestore read costs)
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    getDocs(collection(db, 'ai_training_qa'))
      .then((snapshot) => {
        if (isMounted) {
          const qaList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setTrainedQA(qaList);
        }
      })
      .catch((err) => console.warn('Could not read ai_training_qa:', err));

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Listen to admin replies in real-time ONLY when chat widget is active and open
  useEffect(() => {
    if (!isOpen || !chatId) return;

    const unsubscribe = onSnapshot(doc(db, 'chats', chatId), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.messages && Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(data.messages);
        }
      }
    }, (err) => console.warn('Chat subscription warning:', err));

    return () => unsubscribe();
  }, [isOpen, chatId]);

  // Auto scroll to latest message
  useEffect(() => {
    if (isOpen) {
      messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const initializeChatSession = async (id: string, name: string, email: string) => {
    const chatRef = doc(db, 'chats', id);
    const initialMessage: Message = {
      sender: 'ai',
      text: `Hello ${name}! Welcome to TonyGists Support. Ask our AI Assistant any question or converse with Support Admins in real-time.`,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      senderName: 'Tonygists AI'
    };

    try {
      await setDoc(chatRef, {
        id,
        userEmail: email,
        userName: name,
        lastMessage: "Conversation initialized",
        lastActiveTime: new Date().toISOString(),
        status: 'active',
        messages: [initialMessage]
      }, { merge: true });
    } catch (err) {
      console.error("Failed to initialize chat session", err);
    }
  };

  const handleStartGuestChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim() || !guestEmail.trim()) return;

    const cleanEmail = guestEmail.trim().toLowerCase();
    const cleanName = guestName.trim();
    setIsIdentitySet(true);
    
    // Create chatId for Guest based on email hash/friendly text
    const cleanId = `guest-${cleanEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;
    setChatId(cleanId);
    initializeChatSession(cleanId, cleanName, cleanEmail);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !chatId) return;

    const userMsgText = inputText.trim();
    setInputText('');
    setLoading(true);

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMessage: Message = {
      sender: 'user',
      text: userMsgText,
      time: timestamp,
      senderName: guestName || 'Guest'
    };

    // Update in memory and Firestore instantly
    const chatRef = doc(db, 'chats', chatId);
    const updatedMessages = [...messages, userMessage];
    setMessages(updatedMessages);

    try {
      await setDoc(chatRef, {
        lastMessage: userMsgText,
        lastActiveTime: new Date().toISOString(),
        messages: updatedMessages
      }, { merge: true });

      // Call Server-side proxy API payload to process AI responses with trained Q&A context
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMsgText,
          history: updatedMessages.slice(-8), // send last few rounds of context
          trainedQA: trainedQA
        })
      });

      const data = await response.json();
      const aiResponseText = data.answer || "I apologize, but I could not compute an response. Please check back later.";

      const aiMessage: Message = {
        sender: 'ai',
        text: aiResponseText,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        senderName: 'Tonygists AI'
      };

      const finalMessages = [...updatedMessages, aiMessage];
      setMessages(finalMessages);

      await updateDoc(chatRef, {
        lastMessage: aiResponseText,
        lastActiveTime: new Date().toISOString(),
        messages: finalMessages
      });

    } catch (err) {
      console.error("AI response generation failed:", err);
      // Fallback
      const fallbackMsg: Message = {
        sender: 'ai',
        text: "I am having temporary trouble accessing my cognitive core, but you can rest assured your message has been logged for Tonygists administrators directly!",
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        senderName: 'Tonygists AI'
      };
      setMessages(prev => [...prev, fallbackMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleSendInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryName.trim() || !inquiryEmail.trim() || !inquiryMessage.trim()) return;

    setInquiryLoading(true);
    setInquirySuccess('');

    try {
      // 1. Fire simulation API endpoint
      const response = await fetch('/api/livechat/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: inquiryName.trim(),
          email: inquiryEmail.trim().toLowerCase(),
          message: inquiryMessage.trim(),
          chatHistory: messages
        })
      });

      const resData = await response.json();

      // 2. Log in Firestore under chats or active inquiries so that Super Admin can see it immediately in their notifications pane
      const randomId = `inquiry-${Date.now()}`;
      await setDoc(doc(db, 'chats', randomId), {
        id: randomId,
        userEmail: inquiryEmail.trim().toLowerCase(),
        userName: inquiryName.trim(),
        lastMessage: `[OFFLINE INQUIRY]: ${inquiryMessage.trim()}`,
        lastActiveTime: new Date().toISOString(),
        status: 'active',
        messages: [
          {
            sender: 'user',
            text: inquiryMessage.trim(),
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            senderName: inquiryName.trim()
          },
          {
            sender: 'ai',
            text: "Offline/Email inquiry received. Automatic email response was generated to tonygists@gmail.com and Super Admin notification dashboard.",
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            senderName: "Support Desk"
          }
        ]
      });

      setInquirySuccess(resData.message || "Your inquiry has been logged! Notification successfully dispatched to tonygists@gmail.com.");
      setInquiryMessage('');
    } catch (err) {
      console.error(err);
      setInquirySuccess("Your inquiry was saved to the support notifications log, but system mail server could not trace a callback. Admin will respond here!");
    } finally {
      setInquiryLoading(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 font-sans print:hidden" id="live-chat-support-widget">
      {/* 1. Floating Trigger Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="bg-neutral-905 bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-white rounded-full p-4 shadow-xl hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer flex items-center gap-2"
        >
          <MessageSquare className="h-6 w-6 text-emerald-400 animate-pulse" />
          <span className="text-xs font-semibold tracking-wide pr-1 hidden sm:inline-block">Support Desk</span>
        </button>
      )}

      {/* 2. Floating Chat Screen Panel */}
      {isOpen && (
        <div className="bg-white border border-neutral-200 rounded-2xl shadow-2xl w-[350px] sm:w-[380px] h-[520px] max-h-[90vh] flex flex-col overflow-hidden animate-slideUp">
          
          {/* Header */}
          <div className="bg-neutral-900 text-white px-4 py-3 flex items-center justify-between select-none">
            <div className="flex items-center gap-2.5">
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center">
                  <Bot className="h-4 w-4 text-emerald-400" />
                </div>
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-neutral-900"></span>
              </div>
              <div>
                <h4 className="text-xs font-bold font-sans tracking-wide leading-tight flex items-center gap-1.5">
                  <span>Chat & support</span>
                  <Wifi className="h-3 w-3 text-emerald-500" />
                </h4>
                <p className="text-[10px] text-neutral-400">Online & AI Assisted Desk</p>
              </div>
            </div>
            <button 
              onClick={() => setIsOpen(false)}
              className="text-neutral-400 hover:text-white p-1 hover:bg-neutral-800 rounded-lg transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Navigation Tabs */}
          <div className="bg-neutral-50 border-b border-neutral-150 py-1.5 px-3 flex items-center gap-2 text-xs select-none">
            <button
              onClick={() => setTab('live')}
              className={`flex-grow text-center py-1 rounded-md font-bold font-sans transition ${tab === 'live' ? 'bg-white text-neutral-900 shadow-3xs border border-neutral-200/60' : 'text-neutral-500 hover:text-neutral-900'}`}
            >
              💭 Interactive AI Live
            </button>
            <button
              onClick={() => setTab('inquiry')}
              className={`flex-grow text-center py-1 rounded-md font-bold font-sans transition ${tab === 'inquiry' ? 'bg-white text-neutral-900 shadow-3xs border border-neutral-200/60' : 'text-neutral-500 hover:text-neutral-900'}`}
            >
              ✉️ Drop Inquiry
            </button>
          </div>

          {/* Tab 1: Live Chat / Chat AI Panel */}
          {tab === 'live' && (
            <div className="flex-1 flex flex-col min-h-0 bg-neutral-50/50">
              
              {/* Identity Form (for visitors inside guest session) */}
              {!isIdentitySet ? (
                <form 
                  onSubmit={handleStartGuestChat}
                  className="p-5 flex-1 flex flex-col justify-center space-y-4 max-w-full text-center"
                >
                  <p className="text-xs text-neutral-500 leading-relaxed max-w-[280px] mx-auto">
                    Please provide your name and email to initialize your persistent support session:
                  </p>
                  
                  <div className="space-y-3 max-w-sm mx-auto w-full text-left">
                    <div>
                      <label className="text-[10px] font-bold text-neutral-400 uppercase font-sans">Full Name</label>
                      <input
                        type="text"
                        required
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="e.g. John Doe"
                        className="w-full bg-white border border-neutral-200 rounded-xl px-3 py-2 text-xs mt-1 focus:outline-hidden focus:border-neutral-900 transition"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-neutral-400 uppercase font-sans">Email Address</label>
                      <input
                        type="email"
                        required
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        placeholder="john@example.com"
                        className="w-full bg-white border border-neutral-200 rounded-xl px-3 py-2 text-xs mt-1 focus:outline-hidden focus:border-neutral-900 transition"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full max-w-xs mx-auto bg-neutral-950 hover:bg-neutral-800 text-white font-bold text-xs py-2 px-4 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <span>Start Live Chat Session</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                // Messages List View
                <>
                  <div className="flex-1 overflow-y-auto p-4 space-y-3.5 select-text">
                    {messages.map((msg, idx) => {
                      const isMe = msg.sender === 'user';
                      const isAI = msg.sender === 'ai';
                      return (
                        <div key={idx} className={`flex gap-2.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
                          {!isMe && (
                            <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border mt-0.5 ${isAI ? 'bg-emerald-50 border-emerald-100' : 'bg-indigo-50 border-indigo-100'}`}>
                              {isAI ? <Bot className="h-3.5 w-3.5 text-emerald-600" /> : <UserCheck className="h-3.5 w-3.5 text-indigo-600" />}
                            </div>
                          )}
                          <div className={`flex flex-col space-y-0.5 max-w-[75%]`}>
                            <span className="text-[9px] text-neutral-400 font-medium tracking-wide">
                              {isMe ? 'You' : msg.senderName} • {msg.time}
                            </span>
                            <div className={`text-xs px-3 py-2.5 rounded-2xl leading-relaxed font-sans shadow-3xs ${isMe ? 'bg-neutral-900 text-white rounded-tr-none' : 'bg-white border border-neutral-200 text-neutral-800 rounded-tl-none'}`}>
                              {msg.text}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {loading && (
                      <div className="flex gap-2.5 justify-start">
                        <div className="w-6 h-6 rounded-full bg-neutral-95 bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 animate-spin">
                          <Loader className="h-3.5 w-3.5 text-emerald-600" />
                        </div>
                        <div className="text-[11px] text-neutral-400 font-mono italic animate-pulse flex items-center mt-1">
                          AI Desk thinking...
                        </div>
                      </div>
                    )}
                    <div ref={messageEndRef} />
                  </div>

                  {/* Input Form Footer */}
                  <form 
                    onSubmit={handleSendMessage}
                    className="p-3 border-t border-neutral-150 bg-white flex items-center gap-2 select-none"
                  >
                    <input
                      type="text"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder="Type message..."
                      className="flex-grow bg-neutral-50 px-3 py-2 text-xs rounded-xl focus:outline-hidden focus:bg-white focus:border-neutral-900 border border-neutral-105 transition"
                    />
                    <button
                      type="submit"
                      disabled={!inputText.trim()}
                      className="bg-neutral-950 font-bold hover:bg-neutral-800 disabled:opacity-40 text-white rounded-xl p-2 cursor-pointer transition shrink-0"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* Tab 2: Drop Inquiry Form */}
          {tab === 'inquiry' && (
            <form 
              onSubmit={handleSendInquiry}
              className="flex-1 overflow-y-auto p-5 space-y-4 bg-neutral-50/20"
            >
              <div className="text-center pb-2">
                <Mail className="h-8 w-8 text-neutral-500 mx-auto stroke-[1.5]" />
                <h5 className="text-xs font-bold text-neutral-900 font-sans mt-2">Official Inquiry Submission</h5>
                <p className="text-[10px] text-neutral-400 leading-normal max-w-[260px] mx-auto mt-1">
                  Inquiries will be automatically dispatched to <span className="font-semibold text-neutral-700">tonygists@gmail.com</span> with notification flags.
                </p>
              </div>

              {inquirySuccess && (
                <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 p-3 rounded-xl text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold font-sans">
                    <CheckCircle className="h-4 w-4 text-emerald-600" />
                    <span>Inquiry Logged!</span>
                  </div>
                  <p className="text-[10px] leading-relaxed text-emerald-700">{inquirySuccess}</p>
                </div>
              )}

              <div className="space-y-2.5 text-left">
                {!currentUser && (
                  <>
                    <div>
                      <label className="text-[9px] font-bold text-neutral-400 uppercase font-sans">Your Name</label>
                      <input
                        type="text"
                        required
                        value={inquiryName}
                        onChange={(e) => setInquiryName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full bg-white border border-neutral-200 rounded-xl px-3 py-2 text-xs mt-1 focus:outline-hidden focus:border-neutral-900 transition"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-bold text-neutral-400 uppercase font-sans">Email Address</label>
                      <input
                        type="email"
                        required
                        value={inquiryEmail}
                        onChange={(e) => setInquiryEmail(e.target.value)}
                        placeholder="your@email.com"
                        className="w-full bg-white border border-neutral-200 rounded-xl px-3 py-2 text-xs mt-1 focus:outline-hidden focus:border-neutral-900 transition"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="text-[9px] font-bold text-neutral-400 uppercase font-sans">Your Message</label>
                  <textarea
                    required
                    rows={4}
                    value={inquiryMessage}
                    onChange={(e) => setInquiryMessage(e.target.value)}
                    placeholder="Type detail inquiries or feedback..."
                    className="w-full bg-white border border-neutral-200 rounded-xl px-3 py-2 text-xs mt-1 focus:outline-hidden focus:border-neutral-900 transition resize-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={inquiryLoading}
                className="w-full bg-neutral-950 font-bold hover:bg-neutral-800 disabled:opacity-50 text-white rounded-xl py-2 px-4 text-xs transition cursor-pointer flex items-center justify-center gap-2"
              >
                {inquiryLoading ? (
                  <>
                    <Loader className="h-3.5 w-3.5 animate-spin" />
                    <span>Processing email dispatch...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Send Support Inquiry</span>
                  </>
                )}
              </button>
            </form>
          )}

        </div>
      )}
    </div>
  );
}
