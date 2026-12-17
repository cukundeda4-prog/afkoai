(function () {
  'use strict';

  var MAX_HISTORY = 10;
  var SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  var COPY = {
    en: {
      emptyTitle: 'Ready when you are',
      emptySub:
        'Hold the microphone button below, say something in Bosnian or English, and release to hear my reply.',
      idleLabel: 'Hold microphone to speak',
      idlePlaceholder: 'Your words will appear here as you speak...',
      listeningLabel: 'Listening...',
      listeningPlaceholder: 'Speak now...',
      thinkingLabel: 'Thinking...',
      speakingLabel: 'Speaking...',
      micHintIdle: 'Hold to speak',
      micHintListening: 'Release to send',
      micHintThinking: 'Getting answer...',
      micHintSpeaking: 'Tap button to stop',
      stopBtn: 'Stop speaking',
      clearBtn: 'Clear',
      youLabel: 'You',
      botLabel: 'Afko Bot AI',
      fallbackUnsupported:
        'Voice input is not supported in this browser. Type your message instead:',
      fallbackPlaceholder: 'Type in Bosnian or English...',
      fallbackSend: 'Send',
      errNoInternet: 'No internet connection. Please check your network and try again.',
      errMicDenied:
        'Microphone permission was denied. Please allow microphone access or type your message below.',
      errNoSpeech: 'I did not hear anything. Hold the button and try speaking again.',
      errSpeechFailed: 'Could not capture your voice. Please try again or type below.',
      errApi: 'Sorry, I could not reach the server right now. Please try again.',
    },
    bs: {
      emptyTitle: 'Spreman sam kad god želiš',
      emptySub:
        'Drži dugme mikrofona ispod, reci nešto na bosanskom ili engleskom, i pusti da čuješ moj odgovor.',
      idleLabel: 'Drži mikrofon za govor',
      idlePlaceholder: 'Tvoje riječi će se prikazati ovdje dok govoriš...',
      listeningLabel: 'Slušam...',
      listeningPlaceholder: 'Govori sada...',
      thinkingLabel: 'Razmišljam...',
      speakingLabel: 'Govorim...',
      micHintIdle: 'Drži za govor',
      micHintListening: 'Pusti za slanje',
      micHintThinking: 'Pripremam odgovor...',
      micHintSpeaking: 'Dodirni za prekid',
      stopBtn: 'Zaustavi govor',
      clearBtn: 'Obriši',
      youLabel: 'Ti',
      botLabel: 'Afko Bot AI',
      fallbackUnsupported:
        'Glasovni unos nije podržan u ovom pregledniku. Upiši poruku ispod:',
      fallbackPlaceholder: 'Piši na bosanskom ili engleskom...',
      fallbackSend: 'Pošalji',
      errNoInternet: 'Nema internet konekcije. Provjeri mrežu i pokušaj ponovo.',
      errMicDenied:
        'Dozvola za mikrofon je odbijena. Omogući mikrofon ili upiši poruku ispod.',
      errNoSpeech: 'Nisam ništa čuo. Drži dugme i pokušaj ponovo.',
      errSpeechFailed: 'Nisam uspio snimiti glas. Pokušaj ponovo ili upiši poruku.',
      errApi: 'Žao mi je, trenutno ne mogu dobiti odgovor sa servera. Pokušaj ponovo.',
    },
  };

  var state = {
    lang: 'en',
    mode: 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
    messages: [],
    isHolding: false,
    recognitionSupported: false,
    recognition: null,
    bsFallbackToHr: false,
    finalTranscript: '',
    interimTranscript: '',
    activeAbortController: null,
    audioUnlocked: false,
    currentAudioUrl: null,
    speechSessionId: 0,
    pointerActive: false,
    lastTouchTime: 0,
  };

  var el = {
    langBs: document.getElementById('lang-bs'),
    langEn: document.getElementById('lang-en'),
    clearBtn: document.getElementById('clear-btn'),
    chatHistory: document.getElementById('chat-history'),
    chatEmpty: document.getElementById('chat-empty'),
    emptyTitle: document.getElementById('empty-title'),
    emptySub: document.getElementById('empty-sub'),
    errorBanner: document.getElementById('error-banner'),
    errorText: document.getElementById('error-text'),
    errorClose: document.getElementById('error-close'),
    statusLabel: document.getElementById('status-label'),
    transcriptText: document.getElementById('transcript-text'),
    micWrapper: document.getElementById('mic-wrapper'),
    micBtn: document.getElementById('mic-btn'),
    micHint: document.getElementById('mic-hint'),
    stopBtn: document.getElementById('stop-btn'),
    fallbackForm: document.getElementById('fallback-form'),
    fallbackNote: document.getElementById('fallback-note'),
    fallbackInput: document.getElementById('fallback-input'),
    fallbackSend: document.getElementById('fallback-send'),
  };

  var ttsAudio = new Audio();
  ttsAudio.preload = 'auto';

  function t(key) {
    var dict = COPY[state.lang] || COPY.en;
    return dict[key] || COPY.en[key] || '';
  }

  function showError(message) {
    if (!message) {
      return;
    }
    el.errorText.textContent = message;
    el.errorBanner.hidden = false;
  }

  function clearError() {
    el.errorText.textContent = '';
    el.errorBanner.hidden = true;
  }

  function unlockAudioPlayback() {
    if (state.audioUnlocked) {
      return;
    }
    state.audioUnlocked = true;
    try {
      ttsAudio.src = SILENT_WAV_DATA_URI;
      var playPromise = ttsAudio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(function () {
            ttsAudio.pause();
            ttsAudio.currentTime = 0;
          })
          .catch(function () {
            // Safe to ignore if browser ignores silent unlock
          });
      }
    } catch (e) {
      // Ignore unlock errors
    }
  }

  function setMode(nextMode) {
    state.mode = nextMode;
    el.micWrapper.className = 'mic-wrapper state-' + nextMode;
    el.stopBtn.hidden = nextMode !== 'speaking';

    if (nextMode === 'idle') {
      el.statusLabel.textContent = t('idleLabel');
      el.micHint.textContent = t('micHintIdle');
      el.micBtn.setAttribute('aria-label', t('micHintIdle'));
      el.micBtn.disabled = false;
    } else if (nextMode === 'listening') {
      el.statusLabel.textContent = t('listeningLabel');
      el.micHint.textContent = t('micHintListening');
      el.micBtn.setAttribute('aria-label', t('micHintListening'));
      el.micBtn.disabled = false;
    } else if (nextMode === 'thinking') {
      el.statusLabel.textContent = t('thinkingLabel');
      el.micHint.textContent = t('micHintThinking');
      el.micBtn.setAttribute('aria-label', t('micHintThinking'));
      el.micBtn.disabled = true;
    } else if (nextMode === 'speaking') {
      el.statusLabel.textContent = t('speakingLabel');
      el.micHint.textContent = t('micHintSpeaking');
      el.micBtn.setAttribute('aria-label', t('stopBtn'));
      el.micBtn.disabled = false;
    }

    el.fallbackSend.disabled = nextMode === 'thinking';
  }

  function updateTranscriptDisplay(text, isPlaceholder) {
    el.transcriptText.textContent = text;
    if (isPlaceholder) {
      el.transcriptText.classList.add('is-placeholder');
    } else {
      el.transcriptText.classList.remove('is-placeholder');
    }
  }

  function renderHistory() {
    var existingRows = el.chatHistory.querySelectorAll('.chat-bubble-row');
    for (var i = 0; i < existingRows.length; i += 1) {
      existingRows[i].parentNode.removeChild(existingRows[i]);
    }

    if (state.messages.length === 0) {
      el.chatEmpty.hidden = false;
      el.clearBtn.disabled = true;
      return;
    }

    el.chatEmpty.hidden = true;
    el.clearBtn.disabled = false;

    var visibleMessages = state.messages.slice(-MAX_HISTORY);
    for (var j = 0; j < visibleMessages.length; j += 1) {
      var msg = visibleMessages[j];
      var row = document.createElement('div');
      row.className = 'chat-bubble-row ' + (msg.role === 'user' ? 'is-user' : 'is-assistant');

      var bubble = document.createElement('div');
      bubble.className = 'chat-bubble';

      var sender = document.createElement('span');
      sender.className = 'chat-sender';
      sender.textContent = msg.role === 'user' ? t('youLabel') : t('botLabel');

      var content = document.createElement('span');
      content.textContent = msg.content;

      bubble.appendChild(sender);
      bubble.appendChild(content);
      row.appendChild(bubble);
      el.chatHistory.appendChild(row);
    }

    el.chatHistory.scrollTop = el.chatHistory.scrollHeight;
  }

  function applyLanguageCopy() {
    el.langBs.classList.toggle('is-active', state.lang === 'bs');
    el.langEn.classList.toggle('is-active', state.lang === 'en');
    el.langBs.setAttribute('aria-pressed', state.lang === 'bs' ? 'true' : 'false');
    el.langEn.setAttribute('aria-pressed', state.lang === 'en' ? 'true' : 'false');

    el.clearBtn.textContent = t('clearBtn');
    el.stopBtn.textContent = t('stopBtn');
    el.emptyTitle.textContent = t('emptyTitle');
    el.emptySub.textContent = t('emptySub');
    el.fallbackNote.textContent = t('fallbackUnsupported');
    el.fallbackInput.placeholder = t('fallbackPlaceholder');
    el.fallbackSend.textContent = t('fallbackSend');

    if (state.mode === 'idle') {
      updateTranscriptDisplay(t('idlePlaceholder'), true);
    }
    setMode(state.mode);
    renderHistory();
  }

  function setLanguage(lang) {
    if (lang !== 'bs' && lang !== 'en') {
      return;
    }
    state.lang = lang;
    state.bsFallbackToHr = false;
    document.documentElement.lang = lang;
    applyLanguageCopy();
  }

  function revokeAudioUrl() {
    if (state.currentAudioUrl) {
      try {
        URL.revokeObjectURL(state.currentAudioUrl);
      } catch (e) {
        // Ignore URL cleanup error
      }
      state.currentAudioUrl = null;
    }
  }

  function stopSpeaking() {
    state.speechSessionId += 1;

    try {
      ttsAudio.pause();
      ttsAudio.currentTime = 0;
      ttsAudio.removeAttribute('src');
      ttsAudio.load();
    } catch (e) {
      // Ignore audio reset errors
    }
    revokeAudioUrl();

    if (typeof window.speechSynthesis !== 'undefined') {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {
        // Ignore speechSynthesis cancel errors
      }
    }

    if (state.mode === 'speaking') {
      setMode('idle');
    }
  }

  function pickBestSynthesisVoice(lang) {
    if (typeof window.speechSynthesis === 'undefined') {
      return null;
    }
    var voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) {
      return null;
    }

    var targets = lang === 'bs' ? ['bs-ba', 'bs', 'hr-hr', 'hr'] : ['en-us', 'en'];

    for (var tIdx = 0; tIdx < targets.length; tIdx += 1) {
      var target = targets[tIdx];
      var matching = [];
      for (var i = 0; i < voices.length; i += 1) {
        var voiceLang = (voices[i].lang || '').toLowerCase();
        if (voiceLang === target || voiceLang.indexOf(target + '-') === 0 || voiceLang.indexOf(target) === 0) {
          matching.push(voices[i]);
        }
      }
      if (matching.length > 0) {
        for (var j = 0; j < matching.length; j += 1) {
          var name = matching[j].name || '';
          if (name.indexOf('Google') !== -1 || name.indexOf('Natural') !== -1) {
            return matching[j];
          }
        }
        return matching[0];
      }
    }

    return null;
  }

  function speakWithBrowserFallback(text, lang, sessionId) {
    return new Promise(function (resolve) {
      if (typeof window.speechSynthesis === 'undefined') {
        resolve();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        var utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang === 'bs' ? 'hr-HR' : 'en-US';
        utterance.rate = 1;
        utterance.pitch = 1;

        var chosenVoice = pickBestSynthesisVoice(lang);
        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang || utterance.lang;
        }

        var finished = false;
        var finish = function () {
          if (finished) {
            return;
          }
          finished = true;
          resolve();
        };

        utterance.onend = finish;
        utterance.onerror = finish;

        if (sessionId !== state.speechSessionId) {
          finish();
          return;
        }

        setMode('speaking');
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        resolve();
      }
    });
  }

  function playWavBlob(blob, sessionId) {
    return new Promise(function (resolve, reject) {
      if (sessionId !== state.speechSessionId) {
        resolve();
        return;
      }

      revokeAudioUrl();
      var objectUrl = URL.createObjectURL(blob);
      state.currentAudioUrl = objectUrl;

      var settled = false;
      var cleanup = function () {
        ttsAudio.onended = null;
        ttsAudio.onerror = null;
      };

      ttsAudio.onended = function () {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        revokeAudioUrl();
        resolve();
      };

      ttsAudio.onerror = function () {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        revokeAudioUrl();
        reject(new Error('Audio element failed to play WAV audio.'));
      };

      ttsAudio.src = objectUrl;
      setMode('speaking');

      var playPromise = ttsAudio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(function (err) {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          revokeAudioUrl();
          reject(err);
        });
      }
    });
  }

  async function speakReply(text, lang) {
    state.speechSessionId += 1;
    var mySessionId = state.speechSessionId;

    try {
      var res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text, lang: lang }),
      });

      if (mySessionId !== state.speechSessionId) {
        return;
      }

      if (!res.ok) {
        throw new Error('TTS HTTP ' + res.status);
      }

      var contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.indexOf('audio') === -1) {
        throw new Error('Unexpected TTS content type');
      }

      var blob = await res.blob();
      if (!blob || blob.size < 44) {
        throw new Error('Empty audio payload');
      }

      if (mySessionId !== state.speechSessionId) {
        return;
      }

      await playWavBlob(blob, mySessionId);
    } catch (err) {
      if (mySessionId !== state.speechSessionId) {
        return;
      }
      await speakWithBrowserFallback(text, lang, mySessionId);
    } finally {
      if (mySessionId === state.speechSessionId && state.mode === 'speaking') {
        setMode('idle');
      }
    }
  }

  function detectReplyLanguage(replyText) {
    var lower = ' ' + String(replyText || '').toLowerCase() + ' ';
    if (
      /[čćžšđ]/.test(lower) ||
      /\b(sam|si|smo|ste|jesam|nisam|može|hvala|zdravo|ćao|kako|šta|gdje|zašto|dobro)\b/.test(lower)
    ) {
      return 'bs';
    }
    if (state.lang === 'bs' && !/\b(the|and|is|are|you|that|have|with|for)\b/.test(lower)) {
      return 'bs';
    }
    return state.lang;
  }

  async function sendConversation(userText) {
    var cleanText = String(userText || '').trim();
    if (!cleanText) {
      setMode('idle');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showError(t('errNoInternet'));
      setMode('idle');
      return;
    }

    clearError();
    stopSpeaking();

    state.messages.push({ role: 'user', content: cleanText });
    if (state.messages.length > 20) {
      state.messages = state.messages.slice(-20);
    }
    renderHistory();
    updateTranscriptDisplay(cleanText, false);
    setMode('thinking');

    var controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    state.activeAbortController = controller;

    try {
      var fetchOptions = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: state.messages.slice(-10),
          lang: state.lang,
        }),
      };
      if (controller) {
        fetchOptions.signal = controller.signal;
      }

      var response = await fetch('/api/chat', fetchOptions);
      var data = await response.json().catch(function () {
        return null;
      });

      if (!response.ok || !data || !data.reply) {
        throw new Error((data && data.error) || t('errApi'));
      }

      var replyText = String(data.reply).trim();
      state.messages.push({ role: 'assistant', content: replyText });
      if (state.messages.length > 20) {
        state.messages = state.messages.slice(-20);
      }
      renderHistory();
      updateTranscriptDisplay(replyText, false);

      var speechLang = detectReplyLanguage(replyText);
      await speakReply(replyText, speechLang);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        setMode('idle');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showError(t('errNoInternet'));
      } else {
        showError(t('errApi'));
      }
      setMode('idle');
    } finally {
      if (state.activeAbortController === controller) {
        state.activeAbortController = null;
      }
    }
  }

  function getRecognitionConstructor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function getRecognitionLang() {
    if (state.lang === 'bs') {
      return state.bsFallbackToHr ? 'hr-HR' : 'bs-BA';
    }
    return 'en-US';
  }

  function startSpeechRecognition() {
    var SpeechRec = getRecognitionConstructor();
    if (!SpeechRec) {
      el.fallbackForm.hidden = false;
      return;
    }

    if (state.recognition) {
      try {
        state.recognition.onresult = null;
        state.recognition.onerror = null;
        state.recognition.onend = null;
        state.recognition.abort();
      } catch (e) {
        // Ignore cleanup errors
      }
      state.recognition = null;
    }

    var recognition = new SpeechRec();
    recognition.lang = getRecognitionLang();
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    var sessionFinal = '';
    var hadFatalError = false;

    recognition.onresult = function (event) {
      var interim = '';
      var completed = '';
      for (var i = 0; i < event.results.length; i += 1) {
        var result = event.results[i];
        var transcriptPiece = result[0] && result[0].transcript ? result[0].transcript : '';
        if (result.isFinal) {
          completed += (completed ? ' ' : '') + transcriptPiece.trim();
        } else {
          interim += (interim ? ' ' : '') + transcriptPiece.trim();
        }
      }
      sessionFinal = completed.trim();
      state.interimTranscript = interim.trim();

      var combined = (state.finalTranscript + ' ' + sessionFinal + ' ' + state.interimTranscript)
        .replace(/\s+/g, ' ')
        .trim();
      updateTranscriptDisplay(combined || t('listeningPlaceholder'), !combined);
    };

    recognition.onerror = function (event) {
      var errorCode = event && event.error ? event.error : '';

      if (
        (errorCode === 'language-not-supported' || errorCode === 'service-not-allowed') &&
        state.lang === 'bs' &&
        !state.bsFallbackToHr
      ) {
        state.bsFallbackToHr = true;
        if (state.isHolding) {
          startSpeechRecognition();
        }
        return;
      }

      if (errorCode === 'aborted') {
        return;
      }

      hadFatalError = true;
      state.isHolding = false;

      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
        showError(t('errMicDenied'));
        el.fallbackForm.hidden = false;
      } else if (errorCode === 'network') {
        showError(t('errNoInternet'));
      } else if (errorCode === 'no-speech') {
        showError(t('errNoSpeech'));
      } else {
        showError(t('errSpeechFailed'));
      }
      setMode('idle');
    };

    recognition.onend = function () {
      if (sessionFinal) {
        state.finalTranscript = (state.finalTranscript + ' ' + sessionFinal).trim();
        sessionFinal = '';
      }

      if (hadFatalError) {
        return;
      }

      if (state.isHolding) {
        // Android Chrome stops recognition after brief pauses; resume while button is held.
        try {
          startSpeechRecognition();
        } catch (e) {
          state.isHolding = false;
          setMode('idle');
        }
        return;
      }

      var fullText = (state.finalTranscript + ' ' + state.interimTranscript)
        .replace(/\s+/g, ' ')
        .trim();

      state.finalTranscript = '';
      state.interimTranscript = '';
      state.recognition = null;

      if (fullText) {
        sendConversation(fullText);
      } else {
        updateTranscriptDisplay(t('idlePlaceholder'), true);
        setMode('idle');
      }
    };

    state.recognition = recognition;
    try {
      recognition.start();
    } catch (err) {
      state.isHolding = false;
      showError(t('errSpeechFailed'));
      setMode('idle');
    }
  }

  function beginHoldToSpeak() {
    unlockAudioPlayback();

    if (state.mode === 'speaking') {
      stopSpeaking();
      return;
    }

    if (state.mode === 'thinking' || state.isHolding) {
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showError(t('errNoInternet'));
      return;
    }

    if (!state.recognitionSupported) {
      el.fallbackForm.hidden = false;
      el.fallbackInput.focus();
      showError(t('fallbackUnsupported'));
      return;
    }

    clearError();
    state.isHolding = true;
    state.finalTranscript = '';
    state.interimTranscript = '';
    setMode('listening');
    updateTranscriptDisplay(t('listeningPlaceholder'), true);
    startSpeechRecognition();
  }

  function endHoldToSpeak() {
    if (!state.isHolding) {
      return;
    }
    state.isHolding = false;

    if (state.recognition) {
      try {
        state.recognition.stop();
      } catch (e) {
        var fallbackText = (state.finalTranscript + ' ' + state.interimTranscript).trim();
        state.finalTranscript = '';
        state.interimTranscript = '';
        if (fallbackText) {
          sendConversation(fallbackText);
        } else {
          setMode('idle');
        }
      }
    } else {
      setMode('idle');
    }
  }

  function cancelHoldToSpeak() {
    if (!state.isHolding) {
      return;
    }
    state.isHolding = false;
    state.finalTranscript = '';
    state.interimTranscript = '';
    if (state.recognition) {
      try {
        state.recognition.abort();
      } catch (e) {
        // Ignore abort errors
      }
      state.recognition = null;
    }
    updateTranscriptDisplay(t('idlePlaceholder'), true);
    setMode('idle');
  }

  function bindMicEvents() {
    el.micBtn.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    if (typeof window.PointerEvent !== 'undefined') {
      el.micBtn.addEventListener('pointerdown', function (e) {
        if (e.button && e.button !== 0) {
          return;
        }
        e.preventDefault();
        state.pointerActive = true;
        if (typeof el.micBtn.setPointerCapture === 'function') {
          try {
            el.micBtn.setPointerCapture(e.pointerId);
          } catch (err) {
            // Ignore capture errors
          }
        }
        beginHoldToSpeak();
      });

      el.micBtn.addEventListener('pointerup', function (e) {
        e.preventDefault();
        state.pointerActive = false;
        endHoldToSpeak();
      });

      el.micBtn.addEventListener('pointercancel', function () {
        state.pointerActive = false;
        cancelHoldToSpeak();
      });
    }

    el.micBtn.addEventListener(
      'touchstart',
      function (e) {
        state.lastTouchTime = Date.now();
        if (state.pointerActive) {
          return;
        }
        e.preventDefault();
        beginHoldToSpeak();
      },
      { passive: false }
    );

    el.micBtn.addEventListener(
      'touchend',
      function (e) {
        if (state.pointerActive) {
          return;
        }
        e.preventDefault();
        endHoldToSpeak();
      },
      { passive: false }
    );

    el.micBtn.addEventListener('touchcancel', function () {
      if (state.pointerActive) {
        return;
      }
      cancelHoldToSpeak();
    });

    // Keyboard accessibility (Space / Enter hold-or-stop)
    el.micBtn.addEventListener('keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        beginHoldToSpeak();
      }
    });

    el.micBtn.addEventListener('keyup', function (e) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        endHoldToSpeak();
      }
    });
  }

  function init() {
    state.recognitionSupported = Boolean(getRecognitionConstructor());

    if (!state.recognitionSupported) {
      el.fallbackForm.hidden = false;
    }

    if (typeof window.speechSynthesis !== 'undefined') {
      // Preload voice list for fallback synthesis
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = function () {
        window.speechSynthesis.getVoices();
      };
    }

    el.langBs.addEventListener('click', function () {
      setLanguage('bs');
    });

    el.langEn.addEventListener('click', function () {
      setLanguage('en');
    });

    el.clearBtn.addEventListener('click', function () {
      stopSpeaking();
      clearError();
      state.messages = [];
      updateTranscriptDisplay(t('idlePlaceholder'), true);
      renderHistory();
      setMode('idle');
    });

    el.stopBtn.addEventListener('click', function () {
      stopSpeaking();
    });

    el.errorClose.addEventListener('click', function () {
      clearError();
    });

    el.fallbackForm.addEventListener('submit', function (e) {
      e.preventDefault();
      unlockAudioPlayback();
      var text = el.fallbackInput.value.trim();
      if (!text || state.mode === 'thinking') {
        return;
      }
      el.fallbackInput.value = '';
      sendConversation(text);
    });

    window.addEventListener('offline', function () {
      showError(t('errNoInternet'));
    });

    window.addEventListener('online', function () {
      clearError();
    });

    bindMicEvents();
    applyLanguageCopy();
  }

  init();
})();
