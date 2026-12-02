'use strict';
(() => {
  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => [...context.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = value => Number(value || 0).toLocaleString('pt-BR');
  const rating = value => value == null ? 'Sem nota' : Number(value).toLocaleString('pt-BR', {maximumFractionDigits:2});
  const year = value => value ? String(value).slice(0, 4) : 'Ano não informado';
  const minutes = value => value > 0 ? `${Math.floor(value / 60)}h${value % 60 ? String(value % 60).padStart(2,'0') : ''}` : 'Duração não informada';
  const debounce = (fn, time = 320) => {let timer; return (...args) => {clearTimeout(timer); timer = setTimeout(() => fn(...args), time);};};
  function readStorage(key, fallback) {try {return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch {return fallback;}}
  function writeStorage(key, value) {try {localStorage.setItem(key, JSON.stringify(value)); return true;} catch {return false;}}
  const defaults = () => ({busca:'',generos:[],atores:[],produtoras:[],ano_min:'',ano_max:'',duracao_max:'',nota_min:'',votos_min:0,sem_produtora:false});
  let filters = defaults(), view = 'explorar', sort = 'votos', seed = Math.floor(Math.random() * 2e9);
  let saved = new Set(readStorage('queryboxd-lista', []).filter(id => Number.isInteger(id) && id > 0).slice(0,200));
  const labelCache = {generos:new Map(), atores:new Map(), produtoras:new Map()};
  let page = 0, total = 0, hasMore = false, loading = false, generation = 0, catalogController, facetsController;
  let itemsById = new Map(), renderedIds = new Set(), detailController, detailGeneration = 0, movieStack = [], currentMovie = null;
  let discoveryGeneration = 0, initialHero = false, lastFocus = null, quizState = null, toastTimer;
  let discoveryMode = 'inicio', discoveryResults = null, lastQuizAnswers = null;
  let randomHistory = [];
  const catalogStates = {};
  let related = null, relatedObserver = null, relatedBusy = false;
  const grid = $('#film-grid'), dialog = $('#movie-dialog'), quizDialog = $('#quiz-dialog');
  const movieScroll = $('#movie-scroll');

  async function api(path, signal) {
    const response = await fetch(path, {signal, headers:{Accept:'application/json'}});
    let data; try {data = await response.json();} catch {throw new Error('Não conseguimos ler a resposta. Tente novamente.');}
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Confira os filtros e tente novamente.');
    return data;
  }
  function paramsFor(values = filters, includeList = true) {
    const params = new URLSearchParams();
    Object.entries(values).forEach(([key,value]) => {
      if (Array.isArray(value)) value.forEach(id => params.append(key,id));
      else if (value !== '' && value !== false && value != null && value !== 0) params.set(key,value);
    });
    if (includeList && view === 'lista') saved.forEach(id => params.append('ids',id));
    return params;
  }
  function writeURL() {
    const p = paramsFor(filters, false);
    if (view !== 'explorar') p.set('view',view);
    if (sort !== 'votos') p.set('ordem',sort);
    if (sort === 'surpresa') p.set('semente',seed);
    history.replaceState(null,'',location.pathname + (p.size ? '?' + p : '') + location.hash);
  }
  function restoreURL() {
    const p = new URLSearchParams(location.search);
    filters = defaults();
    for (const name of ['generos','atores','produtoras']) filters[name] = p.getAll(name).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0,30);
    for (const name of ['ano_min','ano_max','duracao_max','nota_min','votos_min']) {const n = Number(p.get(name)); if (n > 0) filters[name] = n;}
    filters.busca = (p.get('busca') || '').slice(0,120);
    filters.sem_produtora = p.get('sem_produtora') === 'true';
    view = ['explorar','descobrir','lista'].includes(p.get('view')) ? p.get('view') : 'explorar';
    sort = ['votos','nota','recentes','antigos','titulo','surpresa'].includes(p.get('ordem')) ? p.get('ordem') : 'votos';
    seed = Number(p.get('semente')) || seed;
  }
  function toast(message) {
    $('#toast').textContent = message; $('#toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').hidden = true, 3000);
  }
  function remember(movie) {if (movie?.id_filme) itemsById.set(Number(movie.id_filme), movie); return movie;}
  function card(movie) {
    remember(movie);
    const id = Number(movie.id_filme), isSaved = saved.has(id);
    const genres = movie.generos?.slice(0,2).join(' · ') || '';
    const connectionLabels = movie.conexoes ? [['palavras','tema','temas'],['generos','gênero','gêneros'],['atores','artista','artistas'],['produtoras','produtora','produtoras']].filter(([key])=>movie.conexoes[key]>0).map(([key,singular,plural])=>`${num(movie.conexoes[key])} ${movie.conexoes[key]===1?singular:plural} em comum`) : [];
    const reason = connectionLabels.length ? `<p class="film-reason">${esc(connectionLabels.join(' · '))}</p>` : movie.palavras_em_comum ? `<p class="film-reason">${num(movie.palavras_em_comum)} palavras-chave em comum<span class="shared-words">${esc((movie.palavras_compartilhadas || []).slice(0,3).join(' · '))}</span></p>` : '';
    return `<article class="film-card" data-film-id="${id}"><div class="poster-frame"><button class="poster-button" data-movie="${id}" aria-label="Ver detalhes de ${esc(movie.titulo)}"><img src="${esc(movie.poster_url || '/assets/poster-placeholder.svg')}" alt="Cartaz de ${esc(movie.titulo)}" loading="lazy" decoding="async" width="342" height="513"><span class="film-rating"><span aria-hidden="true">★</span> ${rating(movie.nota)}</span></button><button class="save-button" data-save="${id}" aria-label="${isSaved ? 'Remover da lista' : 'Quero assistir'}: ${esc(movie.titulo)}" aria-pressed="${isSaved}">${isSaved ? '✓' : '+'}</button></div><button class="film-title" data-movie="${id}">${esc(movie.titulo)}</button><p class="film-meta">${year(movie.data_lancamento)}${movie.duracao > 0 ? ' · ' + minutes(movie.duracao) : ''}${genres ? '<br>' + esc(genres) : ''}</p>${reason}</article>`;
  }
  function skeletons() {grid.innerHTML = Array.from({length:12}, () => '<article class="skeleton" aria-hidden="true"><div class="poster-frame"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></article>').join('');}
  function syncSaveButtons() {
    $('#saved-count').textContent = saved.size;
    $('#saved-count').setAttribute('aria-label',`${saved.size} ${saved.size===1?'filme salvo':'filmes salvos'}`);
    $$('[data-save]').forEach(button => {const checked = saved.has(Number(button.dataset.save));button.setAttribute('aria-pressed',checked);button.textContent = button.classList.contains('save-button') ? (checked ? '✓' : '+') : (checked ? '✓ Na sua lista' : '+ Quero assistir');button.setAttribute('aria-label',`${checked ? 'Remover da lista' : 'Quero assistir'}: ${itemsById.get(Number(button.dataset.save))?.titulo || 'filme'}`);});
  }
  function toggleSaved(id) {
    if (saved.has(id)) {saved.delete(id);toast('Filme removido da sua lista.');}
    else {if (saved.size >= 200) return toast('Sua lista já tem 200 filmes. Remova um para acrescentar outro.'); saved.add(id);toast('Um próximo encontro salvo na sua lista.');}
    if (!writeStorage('queryboxd-lista',[...saved])) toast('A lista ficará disponível apenas enquanto esta página estiver aberta.');
    syncSaveButtons();
    if (view === 'lista') refreshCatalog();
  }
  function syncInputs() {
    $('#search').value = filters.busca; $('#duration').value = filters.duracao_max;
    $('#year-from').value = filters.ano_min; $('#year-to').value = filters.ano_max;
    $('#min-rating').value = filters.nota_min; $('#min-votes').value = filters.votos_min;
    $('#no-studio').checked = filters.sem_produtora; $('#sort').value = sort;
  }
  function renderChips() {
    const chips = [];
    const add = (key,value,label) => chips.push(`<button class="filter-chip" data-remove="${key}" data-value="${value}" aria-label="Remover filtro ${esc(label)}">${esc(label)} <span aria-hidden="true">×</span></button>`);
    for (const key of ['generos','atores','produtoras']) filters[key].forEach(id => add(key,id,labelCache[key].get(id) || ({generos:'Gênero',atores:'Pessoa',produtoras:'Produtora'}[key] + ' ' + id)));
    if (filters.busca) add('busca','',`Título: ${filters.busca}`);
    if (filters.duracao_max) add('duracao_max','',`Até ${minutes(filters.duracao_max)}`);
    if (filters.ano_min) add('ano_min','',`A partir de ${filters.ano_min}`);
    if (filters.ano_max) add('ano_max','',`Até ${filters.ano_max}`);
    if (filters.nota_min) add('nota_min','',`Nota ${filters.nota_min}+`);
    if (filters.votos_min) add('votos_min','',`${num(filters.votos_min)}+ votos`);
    if (filters.sem_produtora) add('sem_produtora','', 'Sem produtora');
    $('#active-filters').innerHTML = chips.join(''); $('#filter-count').textContent = chips.length || '';
  }
  async function refreshFacets() {
    facetsController?.abort(); facetsController = new AbortController();
    if (view === 'lista' && saved.size === 0) {['generos','atores','produtoras'].forEach(key => $(`#facet-${key}`).textContent = 'Salve um filme para começar.');return;}
    const current = facetsController;
    $('#filter-panel').setAttribute('aria-busy','true');
    $$('[data-facet]').forEach(input=>input.disabled=true);
    const p = paramsFor();p.set('ator_busca',$('#actor-search').value);p.set('produtora_busca',$('#studio-search').value);
    try {
      const data = await api('/api/filtros?' + p, current.signal);
      if (current !== facetsController) return;
      for (const key of ['generos','atores','produtoras']) {
        data[key].forEach(item => labelCache[key].set(item.id,item.nome));
        $(`#facet-${key}`).innerHTML = data[key].map(item => `<label class="checkbox-row"><input type="checkbox" data-facet="${key}" value="${item.id}" ${filters[key].includes(item.id) ? 'checked' : ''}><span>${esc(item.nome)}</span><small>${num(item.quantidade)}</small></label>`).join('') || '<p class="filter-help">Nenhuma opção compatível.</p>';
      }
      renderChips();
    } catch (error) {if (error.name !== 'AbortError') {$('#facet-generos').innerHTML = '<p class="filter-help">Não foi possível atualizar as opções. Use “Tentar novamente” no catálogo.</p>';}}
    finally {if(current===facetsController)$('#filter-panel').setAttribute('aria-busy','false');}
  }
  async function loadPage(reset = false) {
    if (!reset && (loading || !hasMore || view === 'descobrir')) return;
    if (reset) {
      catalogController?.abort(); generation++; page = 0; hasMore = false; loading = false;
      renderedIds = new Set(); $('#error-banner').hidden = true; $('#empty-state').hidden = true;
      $('#result-count').textContent = 'Encontrando histórias…';skeletons();
    }
    const token = generation;loading = true;catalogController = new AbortController();
    $('#loading-status').classList.add('loading-dots');$('#loading-status').textContent = reset ? 'Preparando o catálogo' : 'Mais histórias a caminho';$('#load-more').hidden = true;
    try {
      let data;
      if (view === 'lista' && saved.size === 0) data = {itens:[],total_filmes:0,pagina:1,tem_mais:false};
      else {
        const p = paramsFor();p.set('pagina',page+1);p.set('por_pagina',24);p.set('ordem',sort);p.set('semente',seed);
        data = await api('/api/catalogo?' + p,catalogController.signal);
      }
      if (token !== generation) return;
      if (reset) grid.innerHTML = '';
      data.itens.forEach(movie => {if (!renderedIds.has(movie.id_filme)) {renderedIds.add(movie.id_filme);grid.insertAdjacentHTML('beforeend',card(movie));}});
      total = data.total_filmes;page = data.pagina;hasMore = data.tem_mais;
      $('#result-count').textContent = `${num(total)} ${total === 1 ? 'filme encontrado' : 'filmes encontrados'}${total ? ' · ' + num(renderedIds.size) + ' em exibição' : ''}`;
      $('#empty-state').hidden = total > 0;
      $('#empty-description').textContent = view === 'lista' && !saved.size ? 'Use o botão + nos cartazes para guardar os filmes que quer assistir. Sua lista fica salva neste navegador.' : 'Não encontramos filmes com essa combinação. Tente remover um dos filtros.';
      if (!initialHero && data.itens.length && view === 'explorar') {
        const first = data.itens[0];initialHero=true;$('#hero-backdrop').src=first.backdrop_url;$('#hero-film-name').textContent=first.titulo;$('#hero-feature').dataset.movie=first.id_filme;$('#hero-feature').hidden=false;
      }
      $('#loading-status').textContent = hasMore ? '' : total ? 'Você chegou ao fim destas possibilidades. Que tal um novo caminho?' : '';
      $('#load-more').hidden = !hasMore;
    } catch (error) {
      if (error.name === 'AbortError' || token !== generation) return;
      if (reset) grid.innerHTML='';$('#error-text').textContent=error.message;$('#error-banner').hidden=false;$('#loading-status').textContent='';
      if(reset)$('#result-count').textContent='O catálogo está temporariamente indisponível.';
    } finally {if (token === generation) {loading=false;$('#loading-status').classList.remove('loading-dots');}}
  }
  function refreshCatalog() {
    syncInputs();renderChips();writeURL();if(view!=='descobrir'){refreshFacets();loadPage(true);}
  }
  function clearFilters() {filters=defaults();$('#actor-search').value='';$('#studio-search').value='';refreshCatalog();}
  function setView(next, scroll = true) {
    if (!['explorar','descobrir','lista'].includes(next)) return;
    closeFilters();
    if(next!==view){
      if(view!=='descobrir')catalogStates[view]={filters:structuredClone(filters),sort,seed,actor:$('#actor-search').value,studio:$('#studio-search').value};
      if(next!=='descobrir'){
        const state=catalogStates[next];filters=state?structuredClone(state.filters):defaults();sort=state?.sort||'votos';seed=state?.seed||Math.floor(Math.random()*2e9);
        $('#actor-search').value=state?.actor||'';$('#studio-search').value=state?.studio||'';
      }
    }
    view=next;
    $('#hero').hidden=view!=='explorar';$('#discovery-view').hidden=view!=='descobrir';$('#catalog-section').hidden=view==='descobrir';
    $$('.nav-link').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    $('#catalog-title').innerHTML=view==='lista'?'Sua próxima sessão<span>.</span>':'Histórias para explorar<span>.</span>';
    $('#catalog-eyebrow').textContent=view==='lista'?'ENCONTROS GUARDADOS POR VOCÊ':'ESCOLHA O PRIMEIRO PLANO';
    writeURL();
    if(view==='descobrir'){catalogController?.abort();facetsController?.abort();loadDiscovery(discoveryMode);}
    else refreshCatalog();
    if(scroll)window.scrollTo({top:0,behavior:'smooth'});
  }
  function openFilters() {
    lastFocus=document.activeElement;document.body.classList.add('filters-open');$('#filter-backdrop').hidden=false;$('#filter-toggle').setAttribute('aria-expanded','true');
    $('#filter-panel').setAttribute('role','dialog');$('#filter-panel').setAttribute('aria-modal','true');$('#filter-close').focus();
  }
  function closeFilters() {
    const wasOpen=document.body.classList.contains('filters-open');document.body.classList.remove('filters-open');$('#filter-backdrop').hidden=true;$('#filter-toggle').setAttribute('aria-expanded','false');$('#filter-panel').removeAttribute('role');$('#filter-panel').removeAttribute('aria-modal');if(wasOpen)lastFocus?.focus();
  }
  function chooseFilter(type,id,label) {
    if(view==='descobrir'){labelCache[type].set(Number(id),label);const chosen=defaults();chosen[type]=[Number(id)];recommendInDiscover(chosen,[label],false);return;}
    labelCache[type].set(Number(id),label);setView('explorar',false);filters=defaults();filters[type]=[Number(id)];sort='votos';refreshCatalog();$('#catalog-section').scrollIntoView({behavior:'smooth'});
  }
  function dialogState() {document.body.classList.toggle('dialog-open',dialog.open||quizDialog.open);}
  async function openMovie(id, push = true, restoreScroll = 0) {
    if (quizDialog.open) quizDialog.close();closeFilters();
    if(push && currentMovie && currentMovie!==id && dialog.open)movieStack.push({id:currentMovie,scroll:movieScroll.scrollTop});
    if(!dialog.open) {movieStack=[];dialog.showModal();}dialogState();currentMovie=id;
    $('#movie-back').hidden=!movieStack.length;
    $('#close-movie').setAttribute('aria-label',movieStack.length?'Fechar este filme e voltar ao anterior':'Fechar ficha do filme');
    const token=++detailGeneration;detailController?.abort();detailController=new AbortController();
    $('#movie-content').innerHTML=loadingScene('Uma história a caminho…','movie-title');
    movieScroll.scrollTop=0;
    try {
      const movie=remember(await api('/api/filmes/'+id,detailController.signal));if(token!==detailGeneration)return;
      const genres=(movie.generos_detalhes||[]).map(g=>`<button data-select-type="generos" data-select-id="${g.id_genero}" data-select-label="${esc(g.nome)}">${esc(g.nome)} </button>`).join('');
      const studios=movie.produtoras.map(p=>`<button data-select-type="produtoras" data-select-id="${p.id_produtora}" data-select-label="${esc(p.nome)}">${esc(p.nome)} </button>`).join('')||'<p class="similar-explanation">Produtora não informada.</p>';
      const cast=movie.elenco.map(p=>`<button class="actor-card" data-select-type="atores" data-select-id="${p.id_pessoa}" data-select-label="${esc(p.ator_atriz)}"><span class="actor-initial" aria-hidden="true">${esc(p.ator_atriz.split(' ').map(s=>s[0]).slice(0,2).join(''))}</span><span><strong>${esc(p.ator_atriz)}</strong><small>${esc(p.personagem||'Personagem não informado')}</small></span></button>`).join('');
      $('#movie-content').innerHTML=`<div class="movie-backdrop"><img src="${esc(movie.backdrop_url)}" alt="" decoding="async"></div><div class="movie-body"><div class="movie-intro"><img class="movie-poster" src="${esc(movie.poster_url)}" alt="Cartaz de ${esc(movie.titulo)}"><div class="movie-heading"><p class="eyebrow">UM NOVO PLANO PARA SUA SESSÃO</p><h2 id="movie-title">${esc(movie.titulo)}</h2><div class="movie-badges"><span>${year(movie.data_lancamento)}</span><span>${minutes(movie.duracao)}</span><span class="rating">★ ${rating(movie.nota)}</span><span>${num(movie.quantidade_votos)} votos</span></div>${movie.titulo_original!==movie.titulo?`<p class="movie-original">Título original: ${esc(movie.titulo_original)}</p>`:''}</div></div><div class="movie-actions"><button class="button button-primary" data-save="${id}" aria-pressed="${saved.has(id)}">${saved.has(id)?'✓ Na sua lista':'+ Quero assistir'}</button><button class="button button-outline" data-action="scroll-similar">Encontrar histórias parecidas </button></div><div class="pill-links">${genres}</div><section class="movie-section"><h3>A história</h3><p class="movie-synopsis">${esc(movie.sinopse||'Este filme ainda não tem sinopse informada no catálogo.')}</p></section><div class="movie-columns"><section class="movie-section"><h3>Quem faz parte</h3>${cast||'<p class="muted">Elenco não informado.</p>'}</section><div><section class="movie-section"><h3>Por trás da história</h3><div class="pill-links">${studios}</div></section><section class="movie-section"><h3>Entre os temas</h3><p class="similar-explanation">${esc(movie.palavras_chave.join(' · ')||'Palavras-chave não informadas.')}</p></section></div></div><section class="movie-section" id="movie-similar"><h3>Se você gostou deste…</h3><p class="similar-explanation">Outras histórias com palavras-chave em comum. As sugestões consideram os temas cadastrados, depois a nota.</p><div id="similar-results" class="film-grid"><p class="loading-status">Procurando conexões…</p></div></section></div>`;
      const save=$('[data-save]', $('#movie-content')); save.setAttribute('aria-label',`${saved.has(id)?'Remover da lista':'Quero assistir'}: ${movie.titulo}`);
      $('#movie-context').textContent=movie.titulo;
      await loadSimilar(id,token,detailController.signal);
      if(token===detailGeneration)movieScroll.scrollTop=restoreScroll;
    }catch(error){if(error.name!=='AbortError'&&token===detailGeneration)$('#movie-content').innerHTML=`<div class="movie-body" style="padding-top:70px"><h2 id="movie-title">Não conseguimos abrir este filme.</h2><p class="movie-synopsis">${esc(error.message)}</p><button class="button button-outline" data-movie="${id}">Tentar novamente</button></div>`;}
  }
  function backMovie() {
    const previous=movieStack.pop();
    if(previous)openMovie(previous.id,false,previous.scroll);
  }
  function closeMovie() {
    if(movieStack.length)backMovie();
    else dialog.close();
  }
  async function loadSimilar(id,token,signal) {
    try {const data=await api(`/api/similares/${id}?limite=8`,signal);if(token!==detailGeneration)return;$('#similar-results').innerHTML=data.similares.map(card).join('')||'<p class="similar-explanation">Não encontramos outros filmes com palavras-chave em comum neste recorte. Explore um gênero ou o elenco acima para continuar.</p>';}
    catch(error){if(error.name!=='AbortError'&&token===detailGeneration&&$('#similar-results'))$('#similar-results').innerHTML=`<p class="similar-explanation">${esc(error.message)}</p>`;}
  }
  async function loadDiscovery(kind) {
    if(kind==='quiz'){openQuiz();return;}
    if(view!=='descobrir'){setView('descobrir');}
    discoveryMode=kind;
    const token=++discoveryGeneration;const content=$('#discovery-content');
    relatedObserver?.disconnect();
    if(kind==='conexoes'){renderRelated();return;}
    if(kind==='inicio'){content.innerHTML='';return;}
    if(kind==='resultados'){renderDiscoveryResults();return;}
    $$('.discovery-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.discovery===kind));
    if(kind==='similares') {
      content.innerHTML='<div class="discovery-content-heading"><div><h2>Uma história leva a outra.</h2><p>Qual filme fez você querer mais? Encontre-o no nosso catálogo e descubra conexões entre temas, gêneros, elenco e estúdios.</p></div></div><div class="similar-search"><label for="reference-search">Um filme de que você gostou</label><input id="reference-search" type="search" placeholder="Ex.: A Origem" autocomplete="off" maxlength="120"><div id="reference-results" class="autocomplete-list" aria-live="polite"></div></div>';
      $('#reference-search').addEventListener('input',debounce(async()=>{
        const q=$('#reference-search')?.value.trim();if(!q){if($('#reference-results'))$('#reference-results').innerHTML='';return;}
        try{const data=await api('/api/filmes/busca?q='+encodeURIComponent(q));if(token!==discoveryGeneration||$('#reference-search')?.value.trim()!==q)return;
          $('#reference-results').innerHTML=data.itens.map(m=>{remember(m);return `<button class="autocomplete-item" data-related="${m.id_filme}"><img src="${esc(m.poster_url)}" alt="" loading="lazy"><span><strong>${esc(m.titulo)}</strong><small>${year(m.data_lancamento)} · ★ ${rating(m.nota)}</small></span><span style="margin-left:auto"></span></button>`;}).join('')||'<p class="collection-prompt">Não encontramos esse título no recorte. Tente outro nome.</p>';
        }catch(e){if($('#reference-results'))$('#reference-results').textContent=e.message;}
      }));$('#reference-search').focus();return;
    }
    content.innerHTML='<p class="loading-status">Encontrando novos caminhos…</p>';
    try{
      if(kind==='generos') {
        const data=await api('/api/generos?min_filmes=50');if(token!==discoveryGeneration)return;
        data.itens.forEach(g=>labelCache.generos.set(g.id_genero,g.genero));
        content.innerHTML='<div class="discovery-content-heading"><div><h2>Universos bem avaliados.</h2><p>Gêneros com pelo menos 50 filmes, ordenados pela média de avaliação do nosso catálogo. Escolha um para conhecer suas histórias.</p></div></div><div class="collection-grid">'+data.itens.map(g=>`<button class="collection-card" data-select-type="generos" data-select-id="${g.id_genero}" data-select-label="${esc(g.genero)}"><span class="arrow"></span><h3>${esc(g.genero)}</h3><p>${num(g.total_filmes)} filmes · ${num(g.total_votos)} votos</p><span class="average">★ ${rating(g.media_nota)} de média</span></button>`).join('')+'</div>';
      }else if(kind==='produtoras') {
        const data=await api('/api/produtoras?min_filmes=10&limite=30');if(token!==discoveryGeneration)return;
        data.itens.forEach(p=>labelCache.produtoras.set(p.id_produtora,p.produtora));
        content.innerHTML=`<div class="discovery-content-heading"><div><h2>Quem cria histórias que ficam.</h2><p>Estúdios com pelo menos dez filmes e média acima dos ${rating(data.media_global)} do catálogo. As médias se referem apenas aos filmes do nosso recorte.</p></div></div><div class="collection-grid">`+data.itens.map(p=>`<button class="collection-card" data-select-type="produtoras" data-select-id="${p.id_produtora}" data-select-label="${esc(p.produtora)}"><span class="arrow"></span><h3>${esc(p.produtora)}</h3><p>${esc(p.pais_origem||'País não informado')} · ${num(p.qtd_filmes)} filmes</p><span class="average">★ ${rating(p.media_produtora)} de média</span></button>`).join('')+'</div>';
      }else if(kind==='elenco') {
        const opts=await api('/api/filtros');if(token!==discoveryGeneration)return;
        opts.generos.forEach(g=>labelCache.generos.set(g.id,g.nome));
        content.innerHTML='<div class="discovery-content-heading"><div><h2>Rostos que abrem novos caminhos.</h2><p>Descubra artistas nas primeiras quatro posições do elenco, ordenados pela popularidade. Ao escolher alguém, você explora todos os seus filmes no gênero selecionado.</p></div><label>Gênero <select id="cast-genre">'+opts.generos.map(g=>`<option value="${g.id}" ${g.nome==='Aventura'?'selected':''}>${esc(g.nome)}</option>`).join('')+'</select></label></div><div id="cast-results" class="cast-strip"></div>';
        const update=async()=>{const genre=$('#cast-genre');if(!genre)return;const id=Number(genre.value),name=labelCache.generos.get(id);$('#cast-results').innerHTML='<p class="loading-status">Encontrando o elenco…</p>';
          try{const cast=await api('/api/elenco?genero='+encodeURIComponent(name)+'&max_ordem=3&limite=150');if(token!==discoveryGeneration||Number($('#cast-genre')?.value)!==id)return;
            const unique=new Map();cast.itens.forEach(a=>{if(!unique.has(a.id_pessoa))unique.set(a.id_pessoa,a);labelCache.atores.set(a.id_pessoa,a.ator_atriz);});
            $('#cast-results').innerHTML=[...unique.values()].slice(0,32).map(a=>`<button class="actor-card" data-cast-person="${a.id_pessoa}" data-genre-id="${id}" data-label="${esc(a.ator_atriz)}"><span class="actor-initial">${esc(a.ator_atriz.split(' ').map(s=>s[0]).slice(0,2).join(''))}</span><span><strong>${esc(a.ator_atriz)}</strong><small>${esc(a.filme)}</small></span></button>`).join('')||'<p class="collection-prompt">Não encontramos elenco para esse gênero.</p>';
          }catch(e){if($('#cast-results'))$('#cast-results').textContent=e.message;}};
        $('#cast-genre').addEventListener('change',update);update();
      }
    }catch(error){if(token===discoveryGeneration)content.innerHTML=`<div class="error-banner"><h3>Este caminho está temporariamente indisponível.</h3><p>${esc(error.message)}</p><button class="button button-outline" data-discovery="${kind}">Tentar novamente</button></div>`;}
  }

  async function startRelated(id) {
    related={id,pagina:0,itens:[],total_filmes:0,tem_mais:true};
    discoveryMode='conexoes';++discoveryGeneration;relatedBusy=false;
    if(!$('#related-results-tab')){
      $('.discovery-tabs').insertAdjacentHTML('beforeend','<button id="related-results-tab" data-discovery="conexoes"><svg class="ui-icon" aria-hidden="true"><use href="/assets/icons.svg#connections"></use></svg> Filmes parecidos</button>');
    }
    $('#discovery-content').innerHTML=loadingScene('Encontrando histórias com algo em comum…');
    await loadRelated(true);
  }
  async function loadRelated(first=false) {
    if(!related||relatedBusy||(!first&&!related.tem_mais)||view!=='descobrir'||discoveryMode!=='conexoes')return;
    const state=related;const token=discoveryGeneration;relatedBusy=true;
    const button=$('#related-more');if(button){button.disabled=true;button.textContent='Encontrando mais conexões…';}
    try{
      const data=await api(`/api/recomendacoes/${state.id}?pagina=${state.pagina+1}&por_pagina=24`);
      if(state!==related||token!==discoveryGeneration)return;
      const seen=new Set(state.itens.map(m=>m.id_filme));
      Object.assign(state,{referencia:data.referencia,pagina:data.pagina,total_filmes:data.total_filmes,tem_mais:data.tem_mais});
      state.itens.push(...data.itens.filter(m=>!seen.has(m.id_filme)));
      renderRelated();
    }catch(e){if(state===related&&token===discoveryGeneration){
      if(first)$('#discovery-content').innerHTML=`<div class="error-banner"><p>${esc(e.message)}</p><button class="button button-outline" data-action="related-more">Tentar novamente</button></div>`;
      else if(button){button.disabled=false;button.textContent='Tentar carregar mais';}
    }}finally{if(state===related)relatedBusy=false;}
  }
  function renderRelated(){
    relatedObserver?.disconnect();
    if(!related?.referencia){if(related)loadRelated(true);return;}
    $$('.discovery-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.discovery==='conexoes'));
    const d=related;
    $('#discovery-content').innerHTML=`<section class="discovery-results"><div class="discovery-results-heading"><div><p class="eyebrow">A HISTÓRIA CONTINUA</p><h2>Gostou de ${esc(d.referencia.titulo)}?</h2><p>Achei ${num(d.total_filmes)} filmes com conexões para você. Temas em comum têm mais peso; gêneros, elenco e estúdios ajudam a aproximar as histórias.</p><p>Um tema compartilhado ou pelo menos dois tipos de conexão. A ordem combina essas afinidades; votos e nota ajudam no desempate.</p></div><button class="button button-outline" data-discovery="similares">Escolher outro filme</button></div><div id="related-film-grid" class="film-grid">${d.itens.map(card).join('')}</div><p class="loading-status">${num(d.itens.length)} em exibição${d.tem_mais?'':' · Você chegou ao fim destas conexões.'}</p><div id="related-sentinel"></div><button id="related-more" class="button button-outline load-more" data-action="related-more" ${d.tem_mais?'':'hidden'}>Carregar mais filmes</button></section>`;
    relatedObserver=new IntersectionObserver(entries=>{if(entries[0].isIntersecting)loadRelated();},{rootMargin:'500px'});
    relatedObserver.observe($('#related-sentinel'));
  }

  function loadingScene(title,id='') {
    return `<div class="discovery-loading" role="status"><div class="loading-cinema" aria-hidden="true"><span></span><span></span><span></span><svg class="ui-icon"><use href="/assets/icons.svg#film"></use></svg></div><p class="eyebrow">UM NOVO PLANO PARA SUA SESSÃO</p><h2 ${id?`id="${id}"`:''}>${esc(title)}</h2><p>Reunindo histórias, pessoas e possibilidades.</p><div class="loading-track" aria-hidden="true"><span></span></div></div>`;
  }
  function quizFilters(answers) {
    const f={...defaults(),clima:'',exposicao:''};
    if(answers[0]&&answers[0]!=='any')f.generos=[Number(answers[0])];
    if(answers[1]&&answers[1]!=='any')f.clima=answers[1];
    if(answers[2]&&answers[2]!=='any')f.duracao_max=Number(answers[2]);
    if(answers[3]==='new')f.ano_min=2015;
    if(answers[3]==='middle'){f.ano_min=2000;f.ano_max=2014;}
    if(answers[3]==='old')f.ano_max=1999;
    if(answers[4]&&answers[4]!=='any')f.exposicao=answers[4];
    return f;
  }
  function quizCriteria(answers) {
    const f=quizFilters(answers), labels=[];
    if(f.generos.length)labels.push(labelCache.generos.get(f.generos[0])||'Seu gênero escolhido');
    if(f.clima)labels.push({leve:'Para rir e relaxar',intenso:'Tensão e adrenalina',emocionante:'Para se emocionar'}[f.clima]);
    if(f.duracao_max)labels.push('Até '+minutes(f.duracao_max));
    if(f.ano_min)labels.push(f.ano_max?'Entre 2000 e 2014':'De 2015 em diante');
    if(f.ano_max&&!f.ano_min)labels.push('Antes de 2000');
    if(f.exposicao)labels.push(f.exposicao==='conhecidos'?'Sucessos conhecidos':'Fora dos holofotes');
    return labels;
  }
  async function openQuiz(reuse=false) {
    if(dialog.open)dialog.close();
    if(view!=='descobrir')setView('descobrir',false);
    const q={step:0,answers:reuse&&lastQuizAnswers?[...lastQuizAnswers]:Array(5).fill('any'),count:null,version:0};
    quizState=q;
    if(!quizDialog.open)quizDialog.showModal();dialogState();
    $('#quiz-content').innerHTML=loadingScene('Vamos encontrar o filme de hoje.','quiz-title');
    try{
      const data=await api('/api/filtros');if(quizState!==q||!quizDialog.open)return;
      q.genres=data.generos;
      data.generos.forEach(g=>labelCache.generos.set(g.id,g.nome));renderQuiz();
    }catch(e){if(quizState===q)$('#quiz-content').innerHTML=`<h2 id="quiz-title">Não conseguimos começar agora.</h2><p>${esc(e.message)}</p><button class="button button-outline" data-action="quiz">Tentar novamente</button>`;}
  }
  function renderQuiz() {
    const q=quizState;if(!q)return;
    const questions=[
      ['Que tipo de história chama você hoje?','Escolha um gênero para começar ou deixe todas as possibilidades abertas.'],
      ['Qual clima combina com a sua sessão?','Uma pista sobre o tom da história. O clima considera os gêneros de cada filme.'],
      ['Cabe uma sessão rápida ou uma longa viagem?','Quanto tempo você quer reservar para esse filme?'],
      ['Filmes de agora ou uma viagem a outra época?','Você pode ficar nos mais recentes, revisitar os anos 2000 ou ir mais longe.'],
      ['Um sucesso conhecido ou uma descoberta menos óbvia?','A quantidade de avaliações ajuda a distinguir os títulos mais conhecidos dos menos votados.']
    ];
    let options;
    if(q.step===0)options=[['any','Tanto faz','Deixo o caminho aberto'],...q.genres.slice().sort((a,b)=>b.quantidade-a.quantidade).slice(0,9).map(g=>[String(g.id),g.nome,''])];
    if(q.step===1)options=[['leve','Quero rir e relaxar','Comédias e animações'],['intenso','Tensão e adrenalina','Ação, suspense, mistério e terror'],['emocionante','Quero me emocionar','Dramas e romances'],['any','Tanto faz','Estou aberto a qualquer clima']];
    if(q.step===2)options=[['90','Algo mais curto','Até 1h30'],['120','Uma sessão de até 2 horas',''],['150','Posso ficar até 2h30',''],['any','Tanto faz','O tempo que a história precisar']];
    if(q.step===3)options=[['new','Mais recentes','De 2015 em diante'],['middle','Uma volta aos anos 2000','Entre 2000 e 2014'],['old','De outra época','Antes de 2000'],['any','Tanto faz','Não tenho preferência de ano']];
    if(q.step===4)options=[['conhecidos','Um sucesso conhecido','Filmes com muitas avaliações'],['descobertas','Algo fora dos holofotes','Filmes com menos avaliações'],['any','Tanto faz','Pode escolher por mim']];
    const [title,description]=questions[q.step];
    $('#quiz-content').innerHTML=`<div class="quiz-step-label"><p class="eyebrow">SIGA SUA CURIOSIDADE</p><span>${q.step+1} de 5</span></div><div class="quiz-topline" aria-hidden="true">${[0,1,2,3,4].map(i=>`<span class="${i<=q.step?'active':''}"></span>`).join('')}</div><h2 id="quiz-title">${title}</h2><p>${description}</p><div class="quiz-options">${options.map(([value,label,help])=>`<button class="quiz-option ${q.answers[q.step]===value?'selected':''}" data-quiz-answer="${value}" aria-pressed="${q.answers[q.step]===value}"><strong>${esc(label)}</strong>${help?`<small>${esc(help)}</small>`:''}</button>`).join('')}</div><div class="quiz-bottom">${q.step?'<button class="quiz-back" data-action="quiz-back">Voltar</button>':'<span></span>'}<p id="quiz-count">${q.count==null?'Você escolhe o caminho.':num(q.count)+' histórias combinam até aqui.'}</p></div>`;
    $('.quiz-scroll').scrollTop=0;
  }
  async function quizAnswer(value) {
    const q=quizState;if(!q)return;
    q.answers[q.step]=value;q.version++;const version=q.version;
    if(q.step<4){
      q.step++;renderQuiz();
      try{const d=await api('/api/filtros?'+paramsFor(quizFilters(q.answers),false));if(quizState===q&&q.version===version){q.count=d.total_filmes;if($('#quiz-count'))$('#quiz-count').textContent=num(q.count)+' histórias combinam até aqui.';}}catch{}
      return;
    }
    lastQuizAnswers=[...q.answers];
    const chosen=quizFilters(q.answers), criteria=quizCriteria(q.answers);
    quizDialog.close();
    recommendInDiscover(chosen,criteria,true);
  }
  async function recommendInDiscover(chosen,criteria=[],fromQuiz=false) {
    if(view!=='descobrir')setView('descobrir',false);
    discoveryMode='resultados';const token=++discoveryGeneration;
    const content=$('#discovery-content');
    content.innerHTML=loadingScene('Encontrando histórias para você.');
    content.scrollIntoView({behavior:'smooth',block:'start'});
    const p=paramsFor(chosen,false);p.set('semente',Math.floor(Math.random()*2e9));
    try{
      const [data]=await Promise.all([api('/api/descoberta?'+p),new Promise(resolve=>setTimeout(resolve,400))]);
      if(token!==discoveryGeneration)return;
      discoveryResults={...data,criteria:[...criteria],fromQuiz,filters:{...chosen}};
      $('#discovery-results-tab').hidden=false;
      renderDiscoveryResults();
    }catch(e){
      if(token!==discoveryGeneration)return;
      discoveryResults={...(discoveryResults||{}),filters:{...chosen},criteria,fromQuiz,failed:true};
      content.innerHTML=`<div class="error-banner"><h2>Vamos tentar de novo?</h2><p>${esc(e.message)}</p><button class="button button-outline" data-action="discovery-retry">Tentar novamente</button></div>`;
    }
  }
  function renderDiscoveryResults() {
    const d=discoveryResults,content=$('#discovery-content');
    if(!d||d.failed){content.innerHTML='';return;}
    $$('.discovery-tabs button').forEach(button=>button.classList.toggle('active',button.dataset.discovery==='resultados'));
    const count=d.itens.length;
    const description=d.criteria.length?'Histórias que combinam com as suas escolhas. Abra um cartaz para conhecer melhor.':'Você deixou a escolha aberta. Aqui vai uma seleção feita ao acaso.';
    content.innerHTML=`<section class="discovery-results" aria-labelledby="discovery-result-title"><div class="discovery-results-heading"><div><p class="eyebrow">UMA SESSÃO COM A SUA CARA</p><h2 id="discovery-result-title">${count?`Achei ${num(count)} ${count===1?'filme':'filmes'} para você.`:'Vamos abrir outras possibilidades?'}</h2><p id="discovery-result-count">${count?description:'Essas escolhas ficaram restritas demais para o nosso catálogo. Ajuste uma resposta para encontrar outros caminhos.'}</p></div><div class="discovery-result-actions">${d.fromQuiz?'<button class="button button-outline" data-action="quiz-edit">Ajustar respostas</button>':'<button class="button button-outline" data-discovery="inicio">Escolher outro caminho</button>'}${count&&d.randomizado?'<button class="button button-primary" data-action="discovery-refresh">Outras sugestões</button>':''}</div></div><div class="quiz-criteria">${d.criteria.map(c=>`<span>${esc(c)}</span>`).join('')}</div><div id="discovery-film-grid" class="film-grid">${d.itens.map(card).join('')}</div>${!count&&d.fromQuiz?'<button class="button button-primary" data-action="quiz">Começar de novo</button>':''}</section>`;
  }
  async function randomMovie() {
    try{const p=paramsFor();randomHistory.slice(-200).forEach(id=>p.append('excluir',id));const d=await api('/api/escolher?'+p);
      if(!d.filme){toast('Você já explorou todas as opções destes filtros. Comece uma nova busca.');return;}
      randomHistory.push(d.filme.id_filme);remember(d.filme);openMovie(d.filme.id_filme);
    }catch(e){toast(e.message);}
  }

  document.addEventListener('click',event=>{
    const el=event.target.closest('button,a');if(!el)return;
    if(el.matches('.wordmark')){event.preventDefault();setView('explorar');}
    if(el.dataset.view){setView(el.dataset.view);return;}
    if(el.dataset.save){toggleSaved(Number(el.dataset.save));return;}
    if(el.dataset.related){startRelated(Number(el.dataset.related));return;}
    if(el.dataset.movie){openMovie(Number(el.dataset.movie));return;}
    if(el.dataset.discovery){loadDiscovery(el.dataset.discovery);return;}
    if(el.dataset.selectType){dialog.close();chooseFilter(el.dataset.selectType,el.dataset.selectId,el.dataset.selectLabel);return;}
    if(el.dataset.castPerson){const chosen=defaults();chosen.atores=[Number(el.dataset.castPerson)];chosen.generos=[Number(el.dataset.genreId)];labelCache.atores.set(Number(el.dataset.castPerson),el.dataset.label);recommendInDiscover(chosen,[el.dataset.label,labelCache.generos.get(Number(el.dataset.genreId))],false);return;}
    if(el.hasAttribute('data-quiz-answer')){quizAnswer(el.dataset.quizAnswer);return;}
    if(el.dataset.remove){const k=el.dataset.remove;filters[k]=Array.isArray(filters[k])?filters[k].filter(id=>id!==Number(el.dataset.value)):k==='sem_produtora'?false:k==='votos_min'?0:'';refreshCatalog();return;}
    const actions={'related-more':()=>loadRelated(),quiz:()=>openQuiz(),random:randomMovie,clear:clearFilters,'detail-back':backMovie,'scroll-similar':()=>$('#movie-similar')?.scrollIntoView({behavior:'smooth'}),'quiz-back':()=>{if(!quizState)return;quizState.version++;quizState.step=Math.max(0,quizState.step-1);renderQuiz();},'quiz-edit':()=>openQuiz(true),'discovery-refresh':()=>{if(discoveryResults)recommendInDiscover(discoveryResults.filters,discoveryResults.criteria,discoveryResults.fromQuiz);},'discovery-retry':()=>{if(discoveryResults)recommendInDiscover(discoveryResults.filters,discoveryResults.criteria,discoveryResults.fromQuiz);}};
    if(actions[el.dataset.action])actions[el.dataset.action]();
  });
  $('#search').addEventListener('input',debounce(()=>{filters.busca=$('#search').value.trim();refreshCatalog();}));
  $('#actor-search').addEventListener('input',debounce(refreshFacets));$('#studio-search').addEventListener('input',debounce(refreshFacets));
  $('#filter-panel').addEventListener('change',event=>{
    const el=event.target;
    if(el.dataset.facet){const key=el.dataset.facet,id=Number(el.value);filters[key]=el.checked?[...new Set([...filters[key],id])]:filters[key].filter(x=>x!==id);}
    else if(el.id==='duration')filters.duracao_max=el.value?Number(el.value):'';
    else if(el.id==='year-from')filters.ano_min=el.value?Number(el.value):'';
    else if(el.id==='year-to')filters.ano_max=el.value?Number(el.value):'';
    else if(el.id==='min-rating')filters.nota_min=el.value?Number(el.value):'';
    else if(el.id==='min-votes')filters.votos_min=Number(el.value);
    else if(el.id==='no-studio')filters.sem_produtora=el.checked;
    else return;
    randomHistory=[];refreshCatalog();
  });
  $('#sort').addEventListener('change',()=>{sort=$('#sort').value;seed=Math.floor(Math.random()*2e9);refreshCatalog();});
  $('#clear-filters').addEventListener('click',clearFilters);$('#retry').addEventListener('click',refreshCatalog);$('#load-more').addEventListener('click',()=>loadPage());
  $('#filter-toggle').addEventListener('click',openFilters);$('#filter-close').addEventListener('click',closeFilters);$('#filter-backdrop').addEventListener('click',closeFilters);$('#apply-mobile').addEventListener('click',closeFilters);
  $('#close-movie').addEventListener('click',closeMovie);
  dialog.addEventListener('cancel',event=>{if(movieStack.length){event.preventDefault();backMovie();}});$('#close-quiz').addEventListener('click',()=>quizDialog.close());
  dialog.addEventListener('close',()=>{if(dialog.open)return;detailGeneration++;detailController?.abort();currentMovie=null;movieStack=[];dialogState();});
  quizDialog.addEventListener('close',()=>{if(!quizDialog.open)quizState=null;dialogState();});
  [dialog,quizDialog].forEach(d=>d.addEventListener('click',event=>{if(event.target===d){const r=d.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom){if(d===dialog)closeMovie();else d.close();}}}));
  document.addEventListener('keydown',event=>{
    if(!document.body.classList.contains('filters-open'))return;
    if(event.key==='Escape'){closeFilters();return;}
    if(event.key==='Tab'){const focusable=$$('button,input,select,summary', $('#filter-panel')).filter(x=>x.getClientRects().length&&!x.disabled);const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
  });
  document.addEventListener('error',event=>{if(event.target instanceof HTMLImageElement&&!event.target.src.endsWith('/assets/poster-placeholder.svg'))event.target.src='/assets/poster-placeholder.svg';},true);
  new IntersectionObserver(entries=>{if(entries[0].isIntersecting)loadPage();},{rootMargin:'600px'}).observe($('#scroll-sentinel'));
  window.addEventListener('scroll',()=>{$('#back-top').hidden=window.scrollY<800;},{passive:true});$('#back-top').addEventListener('click',()=>window.scrollTo({top:0,behavior:'smooth'}));
  document.documentElement.classList.toggle('motion-off',matchMedia('(prefers-reduced-motion:reduce)').matches);
  let frame=false,pointerX=0,pointerY=0;
  document.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse'||document.documentElement.classList.contains('motion-off'))return;pointerX=e.clientX;pointerY=e.clientY;if(!frame){frame=true;requestAnimationFrame(()=>{document.documentElement.style.setProperty('--mx',pointerX+'px');document.documentElement.style.setProperty('--my',pointerY+'px');frame=false;});}},{passive:true});
  window.addEventListener('resize',()=>{if(innerWidth>850)closeFilters();});
  window.addEventListener('popstate',()=>{restoreURL();setView(view,false);});
  $('.discovery-tabs').append($('#discovery-results-tab'));
  restoreURL();syncInputs();syncSaveButtons();setView(view,false);
  api('/api/destaque').then(data=>{const movie=data.filme;if(!movie)return;remember(movie);initialHero=true;$('#hero-backdrop').src=movie.backdrop_url;$('#hero-film-name').textContent=movie.titulo;$('#hero-feature').dataset.movie=movie.id_filme;$('#hero-feature').hidden=false;}).catch(()=>{});
  api('/api/resumo').then(data=>$('#catalog-size').textContent=num(data.total_filmes)+' filmes para descobrir').catch(()=>{});
})();
