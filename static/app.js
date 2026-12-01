/**
 * CineExplorer — Front-end em JavaScript puro + Chart.js
 * Consome a API FastAPI em /api/* e gerencia as 5 abas de consulta,
 * gráficos interativos, autocomplete, modal de detalhes e visualizador de SQL.
 */

const ID_FILME_PADRAO = 27205; // A Origem (Inception)

const estado = {
  abaAtiva: "catalogo",
  abasCarregadas: new Set(),
  filtros: { generos: [], paises: [] },
  catalogo: {
    busca: "",
    genero: "",
    semProdutora: false,
    pagina: 1,
    porPagina: 20,
  },
  elenco: {
    genero: "Aventura",
    maxOrdem: 3,
    limite: 50,
  },
  generos: {
    minFilmes: 50,
  },
  produtoras: {
    minFilmes: 10,
    pais: "",
    limite: 20,
  },
  similares: {
    idFilme: ID_FILME_PADRAO,
    limite: 12,
  },
};

let chartGeneros = null;
let chartProdutoras = null;

// =============================================================================
// UTILITÁRIOS
// =============================================================================

function escapeHtml(texto) {
  if (texto === null || texto === undefined) return "";
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatarNumero(valor) {
  if (valor === null || valor === undefined) return "—";
  return Number(valor).toLocaleString("pt-BR");
}

function formatarNota(valor) {
  if (valor === null || valor === undefined) return "—";
  return Number(valor).toFixed(2).replace(".", ",");
}

function extrairAno(dataIso) {
  if (!dataIso) return "—";
  return String(dataIso).slice(0, 4);
}

function debounce(fn, atrasoMs = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), atrasoMs);
  };
}

function renderLoading(texto = "Consultando banco MySQL…") {
  return `
    <div class="state-box">
      <div class="spinner"></div>
      <p>${escapeHtml(texto)}</p>
    </div>
  `;
}

function renderVazio(mensagem) {
  return `
    <div class="state-box">
      <p>${escapeHtml(mensagem)}</p>
    </div>
  `;
}

function renderErroLocal(mensagem) {
  return `
    <div class="state-box">
      <p style="color:#ff99a5; font-weight:600;">Não foi possível carregar os dados</p>
      <p>${escapeHtml(mensagem)}</p>
    </div>
  `;
}

function atualizarStatusConexao(online, mensagemErro = "") {
  const pill = document.getElementById("db-status-pill");
  const text = document.getElementById("db-status-text");
  const banner = document.getElementById("global-error-banner");
  const bannerMsg = document.getElementById("global-error-message");

  pill.classList.remove("online", "offline");
  if (online) {
    pill.classList.add("online");
    text.textContent = "MySQL conectado";
    banner.classList.add("hidden");
  } else {
    pill.classList.add("offline");
    text.textContent = "MySQL indisponível";
    bannerMsg.textContent =
      mensagemErro ||
      "Não foi possível conectar ao MySQL. Verifique se o serviço está ativo e se o .env está configurado.";
    banner.classList.remove("hidden");
  }
}

async function fetchJson(url) {
  let resposta;
  try {
    resposta = await fetch(url);
  } catch (_err) {
    atualizarStatusConexao(
      false,
      "Não foi possível comunicar com o servidor FastAPI. Verifique se o uvicorn está em execução."
    );
    throw new Error("Servidor FastAPI inacessível.");
  }

  let dados = null;
  try {
    dados = await resposta.json();
  } catch (_err) {
    dados = null;
  }

  if (!resposta.ok) {
    const detalhe = dados?.detail || `Erro HTTP ${resposta.status}`;
    if (resposta.status === 503) {
      atualizarStatusConexao(false, detalhe);
    }
    throw new Error(detalhe);
  }

  atualizarStatusConexao(true);
  return dados;
}

function atualizarBlocoSql(elementId, sql) {
  const el = document.getElementById(elementId);
  if (el && sql) {
    el.textContent = sql;
  }
}

// =============================================================================
// INICIALIZAÇÃO DE KPIs E FILTROS
// =============================================================================

async function carregarResumo() {
  try {
    const dados = await fetchJson("/api/resumo");
    document.getElementById("kpi-filmes").textContent = formatarNumero(dados.total_filmes);
    document.getElementById("kpi-pessoas").textContent = formatarNumero(dados.total_pessoas);
    document.getElementById("kpi-produtoras").textContent = formatarNumero(dados.total_produtoras);
    document.getElementById("kpi-generos").textContent = formatarNumero(dados.total_generos);
    document.getElementById("kpi-palavras").textContent = formatarNumero(dados.total_palavras_chave);
    document.getElementById("kpi-media").textContent = `★ ${formatarNota(dados.media_nota_global)}`;
  } catch (_err) {
    // Banner global já atualizado pelo fetchJson
  }
}

async function carregarFiltros() {
  try {
    const dados = await fetchJson("/api/filtros");
    estado.filtros = dados;

    const catGenero = document.getElementById("cat-genero");
    const elencoGenero = document.getElementById("elenco-genero");
    const prodPais = document.getElementById("prod-pais");

    catGenero.innerHTML =
      '<option value="">Todos os gêneros</option>' +
      dados.generos
        .map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`)
        .join("");

    elencoGenero.innerHTML = dados.generos
      .map(
        (g) =>
          `<option value="${escapeHtml(g)}" ${
            g === estado.elenco.genero ? "selected" : ""
          }>${escapeHtml(g)}</option>`
      )
      .join("");

    prodPais.innerHTML =
      '<option value="">Todos os países</option>' +
      dados.paises
        .map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`)
        .join("");
  } catch (_err) {
    // Banner global já atualizado
  }
}

// =============================================================================
// ABA 1 — CATÁLOGO GERAL (CONSULTA 1)
// =============================================================================

async function carregarCatalogo() {
  const container = document.getElementById("cat-container");
  const meta = document.getElementById("cat-meta");
  const paginacao = document.getElementById("cat-paginacao");

  container.innerHTML = renderLoading("Carregando catálogo de filmes…");
  paginacao.innerHTML = "";

  const params = new URLSearchParams({
    pagina: String(estado.catalogo.pagina),
    por_pagina: String(estado.catalogo.porPagina),
    sem_produtora: String(estado.catalogo.semProdutora),
  });
  if (estado.catalogo.busca) params.set("busca", estado.catalogo.busca);
  if (estado.catalogo.genero) params.set("genero", estado.catalogo.genero);

  try {
    const dados = await fetchJson(`/api/catalogo?${params.toString()}`);
    atualizarBlocoSql("sql-code-catalogo", dados.sql);

    meta.innerHTML = `
      <span>
        Exibindo <strong>${formatarNumero(dados.itens.length)}</strong> de
        <strong>${formatarNumero(dados.total_filmes)}</strong> filmes distintos
        (agrupados a partir de ${formatarNumero(dados.total_linhas_join)} linhas do JOIN)
      </span>
      <span>Página ${dados.pagina} de ${dados.total_paginas}</span>
    `;

    if (!dados.itens.length) {
      container.innerHTML = renderVazio("Nenhum filme encontrado para os filtros selecionados.");
      return;
    }

    container.innerHTML = dados.itens
      .map((filme) => {
        const badgesGeneros = filme.generos
          .map((g) => `<span class="badge badge-genre">${escapeHtml(g)}</span>`)
          .join("");

        const badgesProdutoras = filme.produtoras
          .map((p) => {
            const semProd = p.toLowerCase().includes("nao informada");
            const cls = semProd ? "badge badge-producer--missing" : "badge badge-producer";
            return `<span class="${cls}">${escapeHtml(p)}</span>`;
          })
          .join("");

        return `
          <article class="movie-card" data-movie-id="${filme.id_filme}" tabindex="0" role="button">
            <div class="movie-card-top">
              <h3 class="movie-title">${escapeHtml(filme.titulo)}</h3>
              <span class="rating-badge">★ ${formatarNota(filme.nota)}</span>
            </div>
            <div class="movie-votes">${formatarNumero(filme.quantidade_votos)} votos</div>
            <div>
              <span class="movie-card-section-label">Gêneros</span>
              <div class="badges-row">${badgesGeneros}</div>
            </div>
            <div>
              <span class="movie-card-section-label">Produtoras</span>
              <div class="badges-row">${badgesProdutoras}</div>
            </div>
          </article>
        `;
      })
      .join("");

    renderPaginacao(dados.pagina, dados.total_paginas);
  } catch (err) {
    meta.textContent = "";
    container.innerHTML = renderErroLocal(err.message);
  }
}

function renderPaginacao(paginaAtual, totalPaginas) {
  const pag = document.getElementById("cat-paginacao");
  if (totalPaginas <= 1) {
    pag.innerHTML = "";
    return;
  }

  const botoes = [];
  botoes.push(
    `<button class="page-btn" data-page="${paginaAtual - 1}" ${
      paginaAtual <= 1 ? "disabled" : ""
    }>← Anterior</button>`
  );

  const inicio = Math.max(1, paginaAtual - 2);
  const fim = Math.min(totalPaginas, paginaAtual + 2);

  if (inicio > 1) {
    botoes.push(`<button class="page-btn" data-page="1">1</button>`);
    if (inicio > 2) botoes.push(`<span class="page-info">…</span>`);
  }

  for (let p = inicio; p <= fim; p += 1) {
    botoes.push(
      `<button class="page-btn ${p === paginaAtual ? "active" : ""}" data-page="${p}">${p}</button>`
    );
  }

  if (fim < totalPaginas) {
    if (fim < totalPaginas - 1) botoes.push(`<span class="page-info">…</span>`);
    botoes.push(`<button class="page-btn" data-page="${totalPaginas}">${totalPaginas}</button>`);
  }

  botoes.push(
    `<button class="page-btn" data-page="${paginaAtual + 1}" ${
      paginaAtual >= totalPaginas ? "disabled" : ""
    }>Próxima →</button>`
  );

  pag.innerHTML = botoes.join("");
}

// =============================================================================
// ABA 2 — ELENCO PRINCIPAL POR GÊNERO (CONSULTA 2)
// =============================================================================

async function carregarElenco() {
  const container = document.getElementById("elenco-container");
  const meta = document.getElementById("elenco-meta");

  container.innerHTML = renderLoading("Carregando elenco principal…");

  const params = new URLSearchParams({
    genero: estado.elenco.genero,
    max_ordem: String(estado.elenco.maxOrdem),
    limite: String(estado.elenco.limite),
  });

  try {
    const dados = await fetchJson(`/api/elenco?${params.toString()}`);
    atualizarBlocoSql("sql-code-elenco", dados.sql);

    meta.innerHTML = `
      <span>
        <strong>${formatarNumero(dados.total)}</strong> atuações em
        <strong>${escapeHtml(dados.filtros.genero)}</strong> com ordem ≤ <strong>${dados.filtros.max_ordem}</strong>
      </span>
      <span>Clique no título de qualquer filme para ver os detalhes</span>
    `;

    if (!dados.itens.length) {
      container.innerHTML = renderVazio("Nenhum registro de elenco encontrado para este filtro.");
      return;
    }

    const linhas = dados.itens
      .map(
        (item) => `
          <tr>
            <td><span class="rank-pill">#${item.ordem_elenco}</span></td>
            <td><strong>${escapeHtml(item.ator_atriz)}</strong></td>
            <td>${escapeHtml(item.personagem || "—")}</td>
            <td>
              <button type="button" class="movie-link-btn" data-movie-id="${item.id_filme}">
                ${escapeHtml(item.filme)}
              </button>
            </td>
            <td class="num-col">${extrairAno(item.data_lancamento)}</td>
            <td class="num-col"><span class="rating-badge">★ ${formatarNota(item.nota)}</span></td>
            <td class="num-col">${formatarNota(item.popularidade)}</td>
          </tr>
        `
      )
      .join("");

    container.innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Ordem</th>
              <th>Ator / Atriz</th>
              <th>Personagem</th>
              <th>Filme</th>
              <th class="num-col">Ano</th>
              <th class="num-col">Nota</th>
              <th class="num-col">Popularidade</th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>
    `;
  } catch (err) {
    meta.textContent = "";
    container.innerHTML = renderErroLocal(err.message);
  }
}

// =============================================================================
// ABA 3 — ESTATÍSTICAS POR GÊNERO (CONSULTA 3 + CHART.JS)
// =============================================================================

async function carregarEstatisticasGeneros() {
  const container = document.getElementById("gen-container");
  const meta = document.getElementById("gen-meta");
  container.innerHTML = renderLoading("Calculando estatísticas por gênero…");

  const params = new URLSearchParams({
    min_filmes: String(estado.generos.minFilmes),
  });

  try {
    const dados = await fetchJson(`/api/generos?${params.toString()}`);
    atualizarBlocoSql("sql-code-generos", dados.sql);

    meta.innerHTML = `
      <span>
        <strong>${formatarNumero(dados.total)}</strong> gêneros com pelo menos
        <strong>${formatarNumero(dados.filtros.min_filmes)}</strong> filmes
      </span>
    `;

    renderGraficoGeneros(dados.itens);

    if (!dados.itens.length) {
      container.innerHTML = renderVazio(
        "Nenhum gênero atingiu o mínimo de filmes selecionado. Reduza o filtro."
      );
      return;
    }

    const linhas = dados.itens
      .map(
        (item, idx) => `
          <tr>
            <td><span class="rank-pill">${idx + 1}</span></td>
            <td><strong>${escapeHtml(item.genero)}</strong></td>
            <td class="num-col">${formatarNumero(item.total_filmes)}</td>
            <td class="num-col"><span class="rating-badge">★ ${formatarNota(item.media_nota)}</span></td>
            <td class="num-col">${formatarNota(item.maior_nota)}</td>
            <td class="num-col">${formatarNumero(item.total_votos)}</td>
          </tr>
        `
      )
      .join("");

    container.innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Gênero</th>
              <th class="num-col">Total de Filmes</th>
              <th class="num-col">Média de Nota</th>
              <th class="num-col">Maior Nota</th>
              <th class="num-col">Total de Votos</th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>
    `;
  } catch (err) {
    meta.textContent = "";
    container.innerHTML = renderErroLocal(err.message);
  }
}

function renderGraficoGeneros(itens) {
  const canvas = document.getElementById("chart-generos");
  if (!canvas || typeof Chart === "undefined") return;

  if (chartGeneros) {
    chartGeneros.destroy();
    chartGeneros = null;
  }

  const labels = itens.map((i) => i.genero);
  const medias = itens.map((i) => i.media_nota);
  const totais = itens.map((i) => i.total_filmes);

  chartGeneros = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "bar",
          label: "Média de Nota",
          data: medias,
          yAxisID: "yNota",
          backgroundColor: "rgba(229, 169, 60, 0.78)",
          borderColor: "#e5a93c",
          borderWidth: 1,
          borderRadius: 6,
          order: 2,
        },
        {
          type: "line",
          label: "Total de Filmes",
          data: totais,
          yAxisID: "yFilmes",
          borderColor: "#d13b4e",
          backgroundColor: "rgba(209, 59, 78, 0.25)",
          pointBackgroundColor: "#ff6b7f",
          pointRadius: 4,
          borderWidth: 2.5,
          tension: 0.28,
          order: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          labels: { color: "#d7dae4", font: { family: "Plus Jakarta Sans" } },
        },
        tooltip: {
          backgroundColor: "#12151f",
          borderColor: "rgba(229, 169, 60, 0.4)",
          borderWidth: 1,
        },
      },
      scales: {
        x: {
          ticks: { color: "#a5a8b6" },
          grid: { color: "rgba(255, 255, 255, 0.05)" },
        },
        yNota: {
          type: "linear",
          position: "left",
          min: 5,
          max: 8.5,
          title: { display: true, text: "Média de Nota", color: "#e5a93c" },
          ticks: { color: "#e5a93c" },
          grid: { color: "rgba(255, 255, 255, 0.06)" },
        },
        yFilmes: {
          type: "linear",
          position: "right",
          beginAtZero: true,
          title: { display: true, text: "Total de Filmes", color: "#ff7e8f" },
          ticks: { color: "#ff7e8f" },
          grid: { drawOnChartArea: false },
        },
      },
    },
  });
}

// =============================================================================
// ABA 4 — PRODUTORAS DE ELITE (CONSULTA 4 + LINHA DE MÉDIA GLOBAL)
// =============================================================================

async function carregarProdutoras() {
  const container = document.getElementById("prod-container");
  const meta = document.getElementById("prod-meta");
  const pill = document.getElementById("prod-media-global-pill");
  const chartNote = document.getElementById("prod-chart-note");

  container.innerHTML = renderLoading("Analisando produtoras acima da média global…");

  const params = new URLSearchParams({
    min_filmes: String(estado.produtoras.minFilmes),
    limite: String(estado.produtoras.limite),
  });
  if (estado.produtoras.pais) params.set("pais", estado.produtoras.pais);

  try {
    const dados = await fetchJson(`/api/produtoras?${params.toString()}`);
    atualizarBlocoSql("sql-code-produtoras", dados.sql);

    pill.innerHTML = `Média global: <strong>★ ${formatarNota(dados.media_global)}</strong>`;
    chartNote.textContent = `Linha tracejada vermelha = média global (${formatarNota(dados.media_global)})`;

    const filtroPaisTexto = dados.filtros.pais ? ` · País: ${dados.filtros.pais}` : "";
    meta.innerHTML = `
      <span>
        <strong>${formatarNumero(dados.total)}</strong> produtoras com ≥ <strong>${dados.filtros.min_filmes}</strong> filmes
        e média superior a <strong>${formatarNota(dados.media_global)}</strong>${escapeHtml(filtroPaisTexto)}
      </span>
    `;

    renderGraficoProdutoras(dados.itens, dados.media_global);

    if (!dados.itens.length) {
      container.innerHTML = renderVazio(
        "Nenhuma produtora encontrada com esses critérios. Experimente reduzir o mínimo de filmes ou mudar o país."
      );
      return;
    }

    const linhas = dados.itens
      .map((item, idx) => {
        const diff = (Number(item.media_produtora) - Number(dados.media_global)).toFixed(2);
        return `
          <tr>
            <td><span class="rank-pill">${idx + 1}</span></td>
            <td><strong>${escapeHtml(item.produtora)}</strong></td>
            <td>${escapeHtml(item.pais_origem || "—")}</td>
            <td class="num-col">${formatarNumero(item.qtd_filmes)}</td>
            <td class="num-col"><span class="rating-badge">★ ${formatarNota(item.media_produtora)}</span></td>
            <td class="num-col"><span class="delta-positive">+${diff.replace(".", ",")}</span></td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Produtora</th>
              <th>País</th>
              <th class="num-col">Qtd. Filmes</th>
              <th class="num-col">Média da Produtora</th>
              <th class="num-col">Acima da Média Global</th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>
    `;
  } catch (err) {
    meta.textContent = "";
    container.innerHTML = renderErroLocal(err.message);
  }
}

function renderGraficoProdutoras(itens, mediaGlobal) {
  const canvas = document.getElementById("chart-produtoras");
  if (!canvas || typeof Chart === "undefined") return;

  if (chartProdutoras) {
    chartProdutoras.destroy();
    chartProdutoras = null;
  }

  // Plugin customizado do Chart.js para desenhar a linha vertical de referência da média global
  const linhaMediaGlobalPlugin = {
    id: "linhaMediaGlobal",
    afterDatasetsDraw(chart) {
      if (!mediaGlobal || !itens.length) return;
      const { ctx, chartArea, scales } = chart;
      const xPos = scales.x.getPixelForValue(mediaGlobal);
      if (xPos < chartArea.left || xPos > chartArea.right) return;

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#d13b4e";
      ctx.moveTo(xPos, chartArea.top);
      ctx.lineTo(xPos, chartArea.bottom);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#ff8090";
      ctx.font = "600 11px 'JetBrains Mono', monospace";
      const texto = `Média global: ${Number(mediaGlobal).toFixed(2)}`;
      const larguraTexto = ctx.measureText(texto).width;
      const posTextoX = Math.min(xPos + 6, chartArea.right - larguraTexto - 4);
      ctx.fillText(texto, posTextoX, chartArea.top + 14);
      ctx.restore();
    },
  };

  const labels = itens.map((i) =>
    i.pais_origem ? `${i.produtora} (${i.pais_origem})` : i.produtora
  );
  const medias = itens.map((i) => i.media_produtora);
  const minEixo = Math.max(0, Math.floor((mediaGlobal - 0.6) * 10) / 10);

  chartProdutoras = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Média da Produtora",
          data: medias,
          backgroundColor: "rgba(229, 169, 60, 0.78)",
          borderColor: "#e5a93c",
          borderWidth: 1,
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#12151f",
          borderColor: "rgba(229, 169, 60, 0.4)",
          borderWidth: 1,
          callbacks: {
            afterLabel(context) {
              const prod = itens[context.dataIndex];
              return `Filmes no catálogo: ${prod.qtd_filmes}`;
            },
          },
        },
      },
      scales: {
        x: {
          min: minEixo,
          suggestedMax: 8.2,
          title: { display: true, text: "Nota Média", color: "#a5a8b6" },
          ticks: { color: "#a5a8b6" },
          grid: { color: "rgba(255, 255, 255, 0.06)" },
        },
        y: {
          ticks: { color: "#e5e3dc", font: { size: 12 } },
          grid: { display: false },
        },
      },
    },
    plugins: [linhaMediaGlobalPlugin],
  });
}

// =============================================================================
// ABA 5 — RECOMENDADOR TEMÁTICO (CONSULTA 5 + AUTOCOMPLETE)
// =============================================================================

async function carregarSimilares(idFilme = estado.similares.idFilme) {
  estado.similares.idFilme = idFilme;

  const hero = document.getElementById("sim-hero");
  const meta = document.getElementById("sim-meta");
  const container = document.getElementById("sim-container");

  hero.innerHTML = renderLoading("Buscando similaridade temática por palavras-chave…");
  container.innerHTML = "";
  meta.textContent = "";

  const params = new URLSearchParams({
    limite: String(estado.similares.limite),
  });

  try {
    const dados = await fetchJson(`/api/similares/${idFilme}?${params.toString()}`);
    atualizarBlocoSql("sql-code-similares", dados.sql);

    const ref = dados.filme_referencia;
    const totalPalavrasRef = ref.palavras_chave.length;

    const tagsRef = totalPalavrasRef
      ? ref.palavras_chave
          .map((p) => `<span class="badge badge-keyword">${escapeHtml(p)}</span>`)
          .join("")
      : '<span class="badge badge-producer">Sem palavras-chave associadas</span>';

    hero.innerHTML = `
      <article class="hero-card">
        <div class="hero-top">
          <div>
            <span class="hero-label">Filme de Referência · ID ${ref.id_filme}</span>
            <h3 class="hero-title">${escapeHtml(ref.titulo)}</h3>
            <p class="hero-original">
              ${escapeHtml(ref.titulo_original)} · ${extrairAno(ref.data_lancamento)}
              ${ref.duracao ? ` · ${ref.duracao} min` : ""}
            </p>
          </div>
          <div style="display:flex; gap:0.6rem; align-items:center;">
            <span class="rating-badge">★ ${formatarNota(ref.nota)}</span>
            <button type="button" class="btn btn-secondary" data-movie-id="${ref.id_filme}">
              Ver ficha completa
            </button>
          </div>
        </div>
        <p class="hero-synopsis">${escapeHtml(ref.sinopse || "Sinopse não disponível.")}</p>
        <div>
          <span class="movie-card-section-label">
            Palavras-chave do filme de referência (${totalPalavrasRef})
          </span>
          <div class="badges-row">${tagsRef}</div>
        </div>
      </article>
    `;

    meta.innerHTML = `
      <span>
        <strong>${formatarNumero(dados.total)}</strong> filmes recomendados com base nas palavras-chave de
        <strong>${escapeHtml(ref.titulo)}</strong>
      </span>
    `;

    if (!dados.similares.length) {
      container.innerHTML = renderVazio(
        "Este filme não possui palavras-chave compartilhadas com outros títulos do catálogo."
      );
      return;
    }

    const maxComum = Math.max(...dados.similares.map((s) => s.palavras_em_comum), 1);

    container.innerHTML = dados.similares
      .map((sim) => {
        const pct = Math.max(12, Math.round((sim.palavras_em_comum / maxComum) * 100));
        const tagsCompartilhadas = sim.palavras_compartilhadas
          .map((kw) => `<span class="badge badge-shared">${escapeHtml(kw)}</span>`)
          .join("");

        return `
          <article class="similar-card">
            <div class="movie-card-top">
              <div>
                <h3 class="movie-title">${escapeHtml(sim.titulo)}</h3>
                <span class="movie-votes">Lançamento: ${extrairAno(sim.data_lancamento)}</span>
              </div>
              <span class="rating-badge">★ ${formatarNota(sim.nota)}</span>
            </div>

            <div class="match-bar-wrap">
              <div class="match-bar-header">
                <span style="color:var(--text-secondary);">Afinidade temática</span>
                <span class="match-count">
                  ${sim.palavras_em_comum} ${sim.palavras_em_comum === 1 ? "palavra" : "palavras"} em comum
                </span>
              </div>
              <div class="match-bar">
                <div class="match-bar-fill" style="width:${pct}%;"></div>
              </div>
            </div>

            <div>
              <span class="movie-card-section-label">Palavras-chave compartilhadas</span>
              <div class="badges-row">${tagsCompartilhadas}</div>
            </div>

            <div class="similar-card-actions">
              <button type="button" class="btn btn-secondary" data-movie-id="${sim.id_filme}">
                Ver detalhes
              </button>
              <button type="button" class="btn btn-ghost" data-use-ref="${sim.id_filme}">
                Usar como referência
              </button>
            </div>
          </article>
        `;
      })
      .join("");
  } catch (err) {
    hero.innerHTML = renderErroLocal(err.message);
  }
}

const buscarAutocomplete = debounce(async (termo) => {
  const lista = document.getElementById("sim-autocomplete");
  const limpo = termo.trim();
  if (limpo.length < 2) {
    lista.classList.add("hidden");
    lista.innerHTML = "";
    return;
  }

  try {
    const dados = await fetchJson(`/api/filmes/busca?q=${encodeURIComponent(limpo)}&limite=12`);
    if (!dados.itens.length) {
      lista.innerHTML =
        '<div style="padding:0.8rem 1rem; color:var(--text-muted); font-size:0.85rem;">Nenhum filme encontrado.</div>';
      lista.classList.remove("hidden");
      return;
    }

    lista.innerHTML = dados.itens
      .map(
        (f) => `
          <button type="button" class="autocomplete-item" data-pick-id="${f.id_filme}" data-pick-title="${escapeHtml(f.titulo)}">
            <span>
              <strong>${escapeHtml(f.titulo)}</strong>
              <span class="autocomplete-sub">${escapeHtml(f.titulo_original)} · ${extrairAno(f.data_lancamento)}</span>
            </span>
            <span class="rating-badge">★ ${formatarNota(f.nota)}</span>
          </button>
        `
      )
      .join("");
    lista.classList.remove("hidden");
  } catch (_err) {
    lista.classList.add("hidden");
  }
}, 260);

// =============================================================================
// MODAL DE DETALHES DO FILME
// =============================================================================

async function abrirModalFilme(idFilme) {
  const modal = document.getElementById("movie-modal");
  const body = document.getElementById("modal-body");

  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  body.innerHTML = renderLoading("Carregando ficha completa do filme…");

  try {
    const f = await fetchJson(`/api/filmes/${idFilme}`);

    const generosHtml = f.generos.length
      ? f.generos.map((g) => `<span class="badge badge-genre">${escapeHtml(g)}</span>`).join("")
      : '<span class="badge badge-producer">Não informado</span>';

    const produtorasHtml = f.produtoras.length
      ? f.produtoras
          .map(
            (p) =>
              `<span class="badge badge-producer">${escapeHtml(p.nome)}${
                p.pais_origem ? ` (${escapeHtml(p.pais_origem)})` : ""
              }</span>`
          )
          .join("")
      : '<span class="badge badge-producer--missing">Produtora nao informada</span>';

    const elencoHtml = f.elenco.length
      ? `<div class="cast-grid">${f.elenco
          .map(
            (e) => `
              <div class="cast-item">
                <strong>${escapeHtml(e.ator_atriz)}</strong>
                <span>${escapeHtml(e.personagem || "Personagem não informado")} · Ordem #${e.ordem}</span>
              </div>
            `
          )
          .join("")}</div>`
      : '<p style="color:var(--text-muted); margin:0;">Elenco não cadastrado.</p>';

    const palavrasHtml = f.palavras_chave.length
      ? f.palavras_chave
          .map((pc) => `<span class="badge badge-keyword">${escapeHtml(pc)}</span>`)
          .join("")
      : '<span class="badge badge-producer">Sem palavras-chave</span>';

    body.innerHTML = `
      <h3 id="modal-title" class="modal-title">${escapeHtml(f.titulo)}</h3>
      <p style="margin:0; color:var(--text-secondary);">${escapeHtml(f.titulo_original)}</p>

      <div class="modal-meta-row">
        <span class="rating-badge">★ ${formatarNota(f.nota)}</span>
        <span>${formatarNumero(f.quantidade_votos)} votos</span>
        <span>Lançamento: ${escapeHtml(f.data_lancamento || "—")}</span>
        <span>Duração: ${f.duracao ? `${f.duracao} min` : "—"}</span>
        <span>Idioma: ${escapeHtml((f.idioma_original || "—").toUpperCase())}</span>
      </div>

      <p style="margin:0 0 1rem; color:#dfe2ec;">${escapeHtml(f.sinopse || "Sinopse não disponível.")}</p>

      <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="modal-btn-similares" data-ref-id="${f.id_filme}">
          Explorar filmes similares a este
        </button>
      </div>

      <div class="modal-section">
        <h4>Gêneros</h4>
        <div class="badges-row">${generosHtml}</div>
      </div>

      <div class="modal-section">
        <h4>Produtoras</h4>
        <div class="badges-row">${produtorasHtml}</div>
      </div>

      <div class="modal-section">
        <h4>Top 10 do Elenco</h4>
        ${elencoHtml}
      </div>

      <div class="modal-section">
        <h4>Palavras-chave (${f.palavras_chave.length})</h4>
        <div class="badges-row">${palavrasHtml}</div>
      </div>
    `;
  } catch (err) {
    body.innerHTML = renderErroLocal(err.message);
  }
}

function fecharModalFilme() {
  document.getElementById("movie-modal").classList.add("hidden");
  document.body.style.overflow = "";
}

// =============================================================================
// NAVEGAÇÃO ENTRE ABAS E EVENTOS
// =============================================================================

function ativarAba(nomeAba, forcarRecarga = false) {
  estado.abaAtiva = nomeAba;

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const ativa = btn.dataset.tab === nomeAba;
    btn.classList.toggle("active", ativa);
    btn.setAttribute("aria-selected", String(ativa));
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${nomeAba}`);
  });

  if (!estado.abasCarregadas.has(nomeAba) || forcarRecarga) {
    estado.abasCarregadas.add(nomeAba);
    if (nomeAba === "catalogo") carregarCatalogo();
    else if (nomeAba === "elenco") carregarElenco();
    else if (nomeAba === "generos") carregarEstatisticasGeneros();
    else if (nomeAba === "produtoras") carregarProdutoras();
    else if (nomeAba === "similares") carregarSimilares();
  }
}

function registrarEventos() {
  // Troca de abas
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => ativarAba(btn.dataset.tab));
  });

  // Botões recolhíveis "Ver SQL executado"
  document.querySelectorAll(".btn-sql-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const drawer = document.getElementById(btn.dataset.sqlTarget);
      if (!drawer) return;
      const estaOculto = drawer.classList.toggle("hidden");
      btn.setAttribute("aria-expanded", String(!estaOculto));
    });
  });

  // Botões "Copiar SQL"
  document.querySelectorAll(".btn-copy-sql").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const code = document.getElementById(btn.dataset.copyTarget);
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code.textContent);
        const original = btn.textContent;
        btn.textContent = "Copiado!";
        setTimeout(() => {
          btn.textContent = original;
        }, 1500);
      } catch (_err) {
        // Ignora se navegador bloquear clipboard sem HTTPS
      }
    });
  });

  // Botão de reconexão global
  document.getElementById("btn-retry-global").addEventListener("click", async () => {
    await carregarResumo();
    await carregarFiltros();
    ativarAba(estado.abaAtiva, true);
  });

  // --- Eventos Aba 1 (Catálogo) ---
  const onBuscaCatalogo = debounce((valor) => {
    estado.catalogo.busca = valor.trim();
    estado.catalogo.pagina = 1;
    carregarCatalogo();
  }, 320);

  document.getElementById("cat-busca").addEventListener("input", (e) => {
    onBuscaCatalogo(e.target.value);
  });

  document.getElementById("cat-genero").addEventListener("change", (e) => {
    estado.catalogo.genero = e.target.value;
    estado.catalogo.pagina = 1;
    carregarCatalogo();
  });

  document.getElementById("cat-sem-produtora").addEventListener("change", (e) => {
    estado.catalogo.semProdutora = e.target.checked;
    estado.catalogo.pagina = 1;
    carregarCatalogo();
  });

  document.getElementById("cat-limpar").addEventListener("click", () => {
    estado.catalogo.busca = "";
    estado.catalogo.genero = "";
    estado.catalogo.semProdutora = false;
    estado.catalogo.pagina = 1;
    document.getElementById("cat-busca").value = "";
    document.getElementById("cat-genero").value = "";
    document.getElementById("cat-sem-produtora").checked = false;
    carregarCatalogo();
  });

  document.getElementById("cat-paginacao").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-page]");
    if (!btn || btn.disabled) return;
    estado.catalogo.pagina = Number(btn.dataset.page);
    carregarCatalogo();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // --- Eventos Aba 2 (Elenco) ---
  document.getElementById("elenco-genero").addEventListener("change", (e) => {
    estado.elenco.genero = e.target.value;
    carregarElenco();
  });

  const onElencoOrdem = debounce((valor) => {
    estado.elenco.maxOrdem = Number(valor);
    carregarElenco();
  }, 200);

  document.getElementById("elenco-max-ordem").addEventListener("input", (e) => {
    document.getElementById("elenco-max-ordem-val").textContent = e.target.value;
    onElencoOrdem(e.target.value);
  });

  document.getElementById("elenco-limite").addEventListener("change", (e) => {
    estado.elenco.limite = Number(e.target.value);
    carregarElenco();
  });

  // --- Eventos Aba 3 (Estatísticas por Gênero) ---
  const onGenerosMin = debounce((valor) => {
    const num = Math.max(1, Number(valor) || 1);
    estado.generos.minFilmes = num;
    carregarEstatisticasGeneros();
  }, 220);

  document.getElementById("gen-min-filmes").addEventListener("input", (e) => {
    document.getElementById("gen-min-filmes-val").textContent = e.target.value;
    document.getElementById("gen-min-filmes-num").value = e.target.value;
    onGenerosMin(e.target.value);
  });

  document.getElementById("gen-min-filmes-num").addEventListener("input", (e) => {
    const val = Math.max(1, Number(e.target.value) || 1);
    document.getElementById("gen-min-filmes-val").textContent = String(val);
    if (val <= 300) document.getElementById("gen-min-filmes").value = String(val);
    onGenerosMin(val);
  });

  // --- Eventos Aba 4 (Produtoras de Elite) ---
  const onProdMin = debounce((valor) => {
    estado.produtoras.minFilmes = Number(valor);
    carregarProdutoras();
  }, 220);

  document.getElementById("prod-min-filmes").addEventListener("input", (e) => {
    document.getElementById("prod-min-filmes-val").textContent = e.target.value;
    onProdMin(e.target.value);
  });

  document.getElementById("prod-pais").addEventListener("change", (e) => {
    estado.produtoras.pais = e.target.value;
    carregarProdutoras();
  });

  document.getElementById("prod-limite").addEventListener("change", (e) => {
    estado.produtoras.limite = Number(e.target.value);
    carregarProdutoras();
  });

  // --- Eventos Aba 5 (Recomendador Temático) ---
  const simBusca = document.getElementById("sim-busca");
  const simLista = document.getElementById("sim-autocomplete");

  simBusca.addEventListener("input", (e) => {
    buscarAutocomplete(e.target.value);
  });

  simLista.addEventListener("click", (e) => {
    const item = e.target.closest("[data-pick-id]");
    if (!item) return;
    const idEscolhido = Number(item.dataset.pickId);
    simBusca.value = item.dataset.pickTitle;
    simLista.classList.add("hidden");
    carregarSimilares(idEscolhido);
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".autocomplete-wrapper")) {
      simLista.classList.add("hidden");
    }
  });

  document.getElementById("sim-limite").addEventListener("change", (e) => {
    estado.similares.limite = Number(e.target.value);
    carregarSimilares();
  });

  document.getElementById("sim-btn-padrao").addEventListener("click", () => {
    simBusca.value = "";
    simLista.classList.add("hidden");
    carregarSimilares(ID_FILME_PADRAO);
  });

  // --- Delegação global: abrir modal de filme ou usar como referência ---
  document.addEventListener("click", (e) => {
    const btnRef = e.target.closest("[data-use-ref]");
    if (btnRef) {
      const id = Number(btnRef.dataset.useRef);
      document.getElementById("sim-busca").value = "";
      carregarSimilares(id);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const btnModalSim = e.target.closest("#modal-btn-similares");
    if (btnModalSim) {
      const id = Number(btnModalSim.dataset.refId);
      fecharModalFilme();
      estado.similares.idFilme = id;
      estado.abasCarregadas.add("similares");
      ativarAba("similares", false);
      carregarSimilares(id);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const alvoFilme = e.target.closest("[data-movie-id]");
    if (alvoFilme) {
      abrirModalFilme(Number(alvoFilme.dataset.movieId));
    }
  });

  // Acessibilidade por teclado nos cards de filme
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      fecharModalFilme();
      simLista.classList.add("hidden");
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".movie-card[data-movie-id]")) {
      e.preventDefault();
      abrirModalFilme(Number(e.target.dataset.movieId));
    }
  });

  // Fechamento do modal
  document.getElementById("modal-close").addEventListener("click", fecharModalFilme);
  document.getElementById("movie-modal").addEventListener("click", (e) => {
    if (e.target.id === "movie-modal") {
      fecharModalFilme();
    }
  });
}

// =============================================================================
// INICIALIZAÇÃO DA APLICAÇÃO
// =============================================================================

document.addEventListener("DOMContentLoaded", async () => {
  registrarEventos();
  await Promise.all([carregarResumo(), carregarFiltros()]);
  ativarAba("catalogo", true);
});
