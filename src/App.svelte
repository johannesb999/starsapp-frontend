<script>
  import { onMount, tick } from "svelte";
  import BaseIcon from "./components/BaseIcon.svelte";
  import ConstellationFigure from "./components/ConstellationFigure.svelte";
  import { groups } from "./lib/constellations";
  import { createSky } from "./lib/sky";
  import { SUN, lightyears, loadStars, magnitude, searchStars } from "./lib/stars";

  const MOBILE = "(max-width: 56rem)";
  const START = "Orion";
  const EASTER_EGG = [1451193, 584955];
  const numbers = ["null", "ein", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];

  let skyCanvas;
  let overlayCanvas;
  let searchInput;
  let sky;

  let status = "loading"; // loading, ready, error
  let stars = [];
  let constellations = {};

  let here = SUN;
  let selected = null; // Sternbild
  let picked = null; // Stern
  let orbiting = false;
  let showLines = true; // Linien und Namen der Sternbilder am Himmel
  let listOpen = true;
  let searching = false; // nur Handy: Suche liegt im unteren Feld
  let sheetOpen = true;
  let query = "";
  let group = groups[0].id;
  let lastClicked = null;

  let mobile = false;
  let cardWidth = 0;
  let cardHeight = 0;
  let sheetHeight = 0;
  let cardX = 0;
  let cardY = 0;

  $: atSun = here.id === SUN.id;
  $: results = searchStars(stars, query);
  $: showFaint = showLines && !selected && atSun;
  $: if (sky) {
    sky.setMarks({
      here,
      selected: showLines ? selected : null,
      ring: picked,
      sun: atSun ? null : SUN,
      faint: showFaint ? Object.values(constellations) : [],
    });
  }
  $: if (sky) sky.setInsets(insetsFor(mobile, listOpen, selected, sheetHeight));

  function insetsFor(isMobile, open, constellation, sheet) {
    return isMobile
      ? { left: 0, right: 0, top: 100, bottom: sheet }
      : { left: open ? 280 : 0, right: constellation ? 352 : 0, top: 0, bottom: 88 };
  }

  onMount(() => {
    const media = window.matchMedia(MOBILE);
    const update = () => (mobile = media.matches);
    update();
    media.addEventListener("change", update);
    sky = createSky({ sky: skyCanvas, overlay: overlayCanvas, onPick: pickFromSky, onFrame: placeCard });
    load();
    return () => {
      media.removeEventListener("change", update);
      sky.destroy();
    };
  });

  async function load() {
    status = "loading";
    try {
      const data = await loadStars();
      stars = data.stars;
      constellations = data.constellations;
      sky.setStars(stars);
      status = "ready";
      await settle();
      sky.face(startPoints());
    } catch (error) {
      console.error(error);
      status = "error";
    }
  }

  const startPoints = () => constellations[START].stars.map((star) => star.world);

  // Warten, bis die Felder ihre neue Größe haben, damit der Blick in die freie Fläche passt
  async function settle() {
    await tick();
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
      setTimeout(resolve, 400);
    });
  }

  const selectedPoints = () => selected.stars.map((star) => star.world);

  async function selectConstellation(key) {
    selected = constellations[key];
    showLines = true;
    picked = null;
    searching = false;
    sheetOpen = true;
    await settle();
    if (orbiting) sky.startOrbit(selectedPoints());
    else sky.look(selectedPoints());
  }

  function closeConstellation() {
    selected = null;
    picked = null;
    if (orbiting) lookAround();
  }

  function pickFromSky(star) {
    if (star?.id === EASTER_EGG[1] && lastClicked === EASTER_EGG[0]) {
      window.open("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "_blank", "noopener");
    }
    lastClicked = star?.id ?? null;
    picked = star;
    searching = false;
    if (star) sheetOpen = true;
  }

  async function lookAt(star) {
    picked = star;
    searching = false;
    sheetOpen = true;
    if (star.id === here.id) return;
    if (orbiting) {
      orbiting = false;
      sky.fly(here.world, [star.world]);
      return;
    }
    await settle();
    sky.look([star.world], { keepZoom: true });
  }

  async function jump(star) {
    here = star;
    picked = null;
    orbiting = false;
    searching = false;
    query = "";
    await settle();
    sky.fly(star.world);
  }

  async function orbit() {
    orbiting = true;
    picked = null;
    await settle();
    sky.startOrbit(selectedPoints());
  }

  function lookAround() {
    orbiting = false;
    sky.fly(here.world, selected ? selectedPoints() : null);
  }

  function lookAtConstellation() {
    showLines = true;
    if (orbiting) lookAround();
    else sky.look(selectedPoints());
  }

  async function openSearch() {
    searching = true;
    sheetOpen = true;
    picked = null;
    await tick();
    searchInput?.focus();
  }

  function closeSearch() {
    searching = false;
    query = "";
  }

  function onKeydown(event) {
    if (event.key !== "Escape") return;
    if (picked) picked = null;
    else if (searching || query) closeSearch();
    else if (selected) closeConstellation();
  }

  // Sternkarte am Rechner neben dem Stern halten, ohne die Felder zu verdecken
  function placeCard() {
    if (!picked || mobile) return;
    const left = listOpen ? 296 : 80;
    const right = window.innerWidth - (selected ? 368 : 16) - cardWidth;
    const bottom = window.innerHeight - 104 - cardHeight;
    if (picked.id === here.id) {
      [cardX, cardY] = [left, bottom];
      return;
    }
    const spot = sky.project(picked.world);
    if (!spot) return;
    let x = spot[0] + 30;
    let y = spot[1] - 40;
    if (x > right) x = spot[0] - 30 - cardWidth;
    if (x < left) {
      x = Math.min(Math.max(spot[0] - 14, left), right);
      y = spot[1] + 32 > bottom ? spot[1] - 32 - cardHeight : spot[1] + 32;
    }
    cardX = Math.round(Math.min(Math.max(x, left), Math.max(left, right)));
    cardY = Math.round(Math.min(Math.max(y, 16), Math.max(16, bottom)));
  }

  const countWord = (count) => numbers[count] ?? String(count);
  const capital = (text) => text[0].toUpperCase() + text.slice(1);

  function describe(constellation, place) {
    const count = countWord(constellation.stars.length);
    if (place.id !== SUN.id) return `Dieselben ${count} Sterne, von ${place.name} aus gesehen.`;
    const near = constellation.stars[0];
    const far = constellation.stars[constellation.stars.length - 1];
    const difference = Math.round((far.dist - near.dist) * 3.26156).toLocaleString("de-DE");
    return `${capital(count)} Sterne, die nur von hier aus nebeneinander stehen. ${far.name} ist ${difference} Lichtjahre weiter weg als ${near.name}.`;
  }

  $: mobileStars = selected ? [...selected.stars].sort((a, b) => (b.id === here.id) - (a.id === here.id)) : [];
</script>

<svelte:window on:keydown={onKeydown} />

<main class:is-mobile={mobile} aria-busy={status === "loading"}>
  <canvas class="sky" bind:this={skyCanvas} aria-hidden="true"></canvas>
  <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
  <canvas
    class="overlay"
    bind:this={overlayCanvas}
    tabindex="0"
    role="application"
    aria-label="Sternenhimmel. Mit den Pfeiltasten umschauen, mit Plus und Minus zoomen."
  ></canvas>

  {#if status === "loading"}
    <p class="notice" role="status">Sterne werden geladen</p>
  {:else if status === "error"}
    <div class="notice" role="alert">
      <p>Die Sterndaten sind gerade nicht erreichbar.</p>
      <button class="button button--primary" on:click={load}>Noch einmal versuchen</button>
    </div>
  {:else if mobile}
    <div class="topbar">
      <button class="chip" on:click={() => pickFromSky(here)} aria-label="Dein Standort: {here.name}">
        <span class="dot" class:dot--star={!atSun}></span><span class="chip__name">{here.name}</span>
      </button>
      <div class="topbar__actions">
        <button
          class="chip chip--icon"
          class:is-on={showLines}
          aria-pressed={showLines}
          on:click={() => (showLines = !showLines)}
          aria-label="Sternbilder anzeigen"><BaseIcon name="constellation" /></button
        >
        {#if !atSun}
          <button class="chip chip--icon" on:click={() => lookAt(SUN)} aria-label="Sonne ansehen"><BaseIcon name="sun" /></button>
        {/if}
        {#if selected}
          <button
            class="chip chip--icon"
            class:is-on={orbiting}
            aria-pressed={orbiting}
            on:click={orbiting ? lookAround : orbit}
            aria-label="Sternbild umkreisen"><BaseIcon name="orbit" /></button
          >
        {/if}
        <button class="chip chip--icon" on:click={openSearch} aria-label="Stern suchen"><BaseIcon name="search" /></button>
      </div>
    </div>

    <section class="panel sheet" bind:clientHeight={sheetHeight} aria-label="Auswahl">
      <button
        class="sheet__grab"
        on:click={() => (sheetOpen = !sheetOpen)}
        aria-expanded={sheetOpen}
        aria-label={sheetOpen ? "Feld einklappen" : "Feld ausklappen"}><span></span></button
      >
      {#if searching}
        <div class="head">
          <h1>Stern suchen</h1>
          <button class="icon-button" on:click={closeSearch} aria-label="Suche schließen"><BaseIcon name="close" /></button>
        </div>
        {#if sheetOpen}
          <form class="search" role="search" on:submit|preventDefault={() => results[0] && lookAt(results[0])}>
            <BaseIcon name="search" />
            <input bind:this={searchInput} bind:value={query} type="search" placeholder="Zum Beispiel Regulus" aria-label="Name des Sterns" autocomplete="off" />
          </form>
          <ul class="sheet__scroll">
            {#each results as star (star.id)}
              <li>
                <button class="row" on:click={() => lookAt(star)}>
                  <span class="row__name">{star.name}</span><span class="row__value">{lightyears(star)} Lj.</span>
                </button>
              </li>
            {:else}
              {#if query}<li class="empty">Kein Stern mit diesem Namen gefunden.</li>{/if}
            {/each}
          </ul>
        {/if}
      {:else if picked}
        <div class="head">
          <h1>{picked.name}</h1>
          <button class="icon-button" on:click={() => (picked = null)} aria-label="Stern schließen"><BaseIcon name="close" /></button>
        </div>
        {#if sheetOpen}
          <div class="sheet__body">
            <dl>
              {#if picked.constellation}<dt>Sternbild</dt><dd>{picked.constellation}</dd>{/if}
              {#if picked.id !== SUN.id}<dt>Entfernung zur Sonne</dt><dd>{lightyears(picked)} Lichtjahre</dd>{/if}
              <dt>Scheinbare Helligkeit</dt><dd>{magnitude(picked.mag)}</dd>
              <dt>Absolute Helligkeit</dt><dd>{magnitude(picked.absmag)}</dd>
            </dl>
            <div class="actions">
              {#if picked.id !== here.id}
                <button class="button button--primary" on:click={() => jump(picked)}><BaseIcon name="jump" />Hinspringen</button>
              {/if}
              {#if picked.wikiUrl}
                <a class="button" href={picked.wikiUrl} target="_blank" rel="noopener noreferrer">Wikipedia</a>
              {/if}
            </div>
          </div>
        {/if}
      {:else if selected}
        <div class="head">
          <h1>{selected.name}</h1>
          <button class="icon-button" on:click={closeConstellation} aria-label="Sternbild schließen"><BaseIcon name="close" /></button>
        </div>
        {#if sheetOpen}
          <p class="lead">{describe(selected, here).split(". ")[0].replace(/\.?$/, ".")}</p>
          {#key here.id}
          <ul class="sheet__scroll sheet__scroll--stars">
            {#each mobileStars as star (star.id)}
              <li class="star">
                <button class="star__name" on:click={() => pickFromSky(star)}>{star.name}</button>
                <span class="star__distance">{lightyears(star)} Lj.</span>
                {#if star.id === here.id}
                  <span class="star__here">Du bist hier</span>
                {:else}
                  <button class="icon-button" on:click={() => lookAt(star)} aria-label="{star.name} ansehen"><BaseIcon name="look" /></button>
                  <button class="icon-button icon-button--accent" on:click={() => jump(star)} aria-label="Zu {star.name} springen"><BaseIcon name="jump" /></button>
                {/if}
              </li>
            {/each}
          </ul>
          {/key}
        {/if}
      {:else}
        <div class="head"><h1>Sternbild wählen</h1></div>
        {#if sheetOpen}
          <div class="segment segment--wide">
            {#each groups as { id, short }}
              <button class:is-on={group === id} aria-pressed={group === id} on:click={() => (group = id)}>{short}</button>
            {/each}
          </div>
          <ul class="grid">
            {#each groups.find(({ id }) => id === group).items as { key, name } (key)}
              <li>
                <button class="cell" on:click={() => selectConstellation(key)}>
                  <ConstellationFigure segments={constellations[key].segments} width={64} height={50} stroke={1.4} radius={1.7} padding={3} />
                  {name}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
      {#if !atSun && !picked && !searching}
        <div class="sheet__foot">
          {#if selected}
            <button class="button" on:click={lookAtConstellation}><BaseIcon name="look" />Sternbild ansehen</button>
          {/if}
          <button class="button" on:click={() => jump(SUN)}><BaseIcon name="back" />Zur Sonne</button>
        </div>
      {/if}
    </section>
  {:else}
    {#if listOpen}
      <nav class="panel rail" aria-label="Sternbilder">
        <div class="rail__head">
          <h1>JumpStar</h1>
          <button class="icon-button" on:click={() => (listOpen = false)} aria-label="Liste ausblenden" title="Liste ausblenden"><BaseIcon name="list-close" /></button>
        </div>
        <form class="search" role="search" on:submit|preventDefault={() => results[0] && lookAt(results[0])}>
          <BaseIcon name="search" />
          <input bind:value={query} type="search" placeholder="Stern suchen" aria-label="Stern suchen" autocomplete="off" />
        </form>
        <button class="toggle" role="switch" aria-checked={showLines} on:click={() => (showLines = !showLines)}>
          Sternbilder anzeigen<span class="toggle__track"></span>
        </button>
        <div class="rail__scroll">
          {#if query.trim()}
            <h2 class="caption">Sterne</h2>
            <ul>
              {#each results as star (star.id)}
                <li>
                  <button class="row" class:is-on={picked?.id === star.id} on:click={() => lookAt(star)}>
                    <span class="row__name">{star.name}</span><span class="row__value">{lightyears(star)} Lj.</span>
                  </button>
                </li>
              {:else}
                <li class="empty">Kein Stern mit diesem Namen gefunden.</li>
              {/each}
            </ul>
          {:else}
            {#each groups as { id, title, items } (id)}
              <h2 class="caption">{title}</h2>
              <ul>
                {#each items as { key, name } (key)}
                  <li>
                    <button class="row" class:is-on={selected?.key === key} aria-pressed={selected?.key === key} on:click={() => selectConstellation(key)}>
                      <ConstellationFigure segments={constellations[key].segments} width={34} height={30} />{name}
                    </button>
                  </li>
                {/each}
              </ul>
            {/each}
          {/if}
        </div>
      </nav>
    {:else}
      <button class="chip chip--icon reopen" on:click={() => (listOpen = true)} aria-label="Liste einblenden" title="Liste einblenden"><BaseIcon name="list-open" /></button>
    {/if}

    {#if selected}
      <section class="panel details" aria-label="Sternbild {selected.name}">
        <div class="head">
          <h1>{selected.name}</h1>
          <button class="icon-button" on:click={closeConstellation} aria-label="Sternbild schließen"><BaseIcon name="close" /></button>
        </div>
        <p class="lead">{describe(selected, here)}</p>
        {#if !atSun}
          <figure class="reference">
            <figcaption>Von der Sonne aus</figcaption>
            <ConstellationFigure segments={selected.segments} width={280} height={120} stroke={1.75} radius={2.6} padding={8} />
          </figure>
        {/if}
        <div class="caption caption--columns"><span>Sterne</span><span>Entfernung zur Sonne</span></div>
        <ul class="details__scroll">
          {#each selected.stars as star (star.id)}
            <li class="star" class:is-on={picked?.id === star.id}>
              <button class="star__name" on:click={() => pickFromSky(star)}>{star.name}</button>
              <span class="star__distance">{lightyears(star)} Lj.</span>
              {#if star.id === here.id}
                <span class="star__here">Du bist hier</span>
              {:else}
                <button class="icon-button" on:click={() => lookAt(star)} aria-label="{star.name} ansehen" title="Ansehen"><BaseIcon name="look" /></button>
                <button class="icon-button icon-button--accent" on:click={() => jump(star)} aria-label="Zu {star.name} springen" title="Hinspringen"><BaseIcon name="jump" /></button>
              {/if}
            </li>
          {/each}
        </ul>
        <button class="link" on:click={lookAtConstellation}><BaseIcon name="look" size="1.125rem" />Sternbild ansehen</button>
        <a class="link" href={selected.wiki} target="_blank" rel="noopener noreferrer"><BaseIcon name="external" size="1.125rem" />Wikipedia</a>
      </section>
    {/if}

    <section class="panel location" class:location--wide={!listOpen} aria-label="Dein Standort">
      <button class="location__place" on:click={() => pickFromSky(here)} title="Angaben zu {here.name}">
        <span class="dot" class:dot--star={!atSun}></span>
        <span><small>Dein Standort</small>{here.name}</span>
      </button>
      {#if selected}
        <div class="segment">
          <button class:is-on={!orbiting} aria-pressed={!orbiting} on:click={() => orbiting && lookAround()}><BaseIcon name="look" size="1.125rem" />Umschauen</button>
          <button class:is-on={orbiting} aria-pressed={orbiting} on:click={() => !orbiting && orbit()}><BaseIcon name="orbit" size="1.125rem" />Umkreisen</button>
        </div>
      {/if}
      {#if !atSun}
        <button class="button" on:click={() => lookAt(SUN)} aria-label="Sonne ansehen" title="Sonne ansehen"><BaseIcon name="sun" size="1.125rem" /><span>Sonne ansehen</span></button>
        <button class="button" on:click={() => jump(SUN)} aria-label="Zurück zur Sonne" title="Zurück zur Sonne"><BaseIcon name="back" size="1.125rem" /><span>Zurück zur Sonne</span></button>
      {/if}
    </section>

    {#if picked}
      <section class="panel card" bind:clientWidth={cardWidth} bind:clientHeight={cardHeight} style="transform: translate({cardX}px, {cardY}px)" aria-label="Stern {picked.name}">
        <h1>{picked.name}</h1>
        <dl>
          {#if picked.constellation}<dt>Sternbild</dt><dd>{picked.constellation}</dd>{/if}
          {#if picked.id !== SUN.id}<dt>Entfernung zur Sonne</dt><dd>{lightyears(picked)} Lichtjahre</dd>{/if}
          <dt>Scheinbare Helligkeit</dt><dd>{magnitude(picked.mag)}</dd>
          <dt>Absolute Helligkeit</dt><dd>{magnitude(picked.absmag)}</dd>
        </dl>
        <div class="actions">
          {#if picked.id !== here.id}
            <button class="button button--primary" on:click={() => jump(picked)}><BaseIcon name="jump" size="1.125rem" />Hinspringen</button>
          {/if}
          {#if picked.wikiUrl}
            <a class="button" href={picked.wikiUrl} target="_blank" rel="noopener noreferrer">Wikipedia</a>
          {/if}
        </div>
      </section>
    {/if}
  {/if}
</main>

<style>
  main {
    position: fixed;
    inset: 0;
    user-select: none;
    -webkit-user-select: none;
  }
  .sky,
  .overlay {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }
  .overlay {
    touch-action: none;
    cursor: grab;
  }
  .panel {
    position: absolute;
    z-index: var(--z-ui);
    background: var(--surface-panel);
    border: var(--border-width) solid var(--border-panel);
    border-radius: var(--radius-4);
  }
  .notice {
    position: absolute;
    inset: 0;
    margin: auto;
    width: fit-content;
    height: fit-content;
    display: grid;
    justify-items: center;
    gap: var(--space-4);
    padding: var(--space-4);
    font-size: var(--font-size-md);
    text-align: center;
    color: var(--text-soft);
  }

  /* Liste links */
  .rail {
    left: var(--panel-inset);
    top: var(--panel-inset);
    bottom: var(--panel-inset);
    width: var(--rail-width);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .rail__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-5);
  }
  .rail__head h1 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-title);
  }
  .rail__scroll,
  .details__scroll,
  .sheet__scroll {
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--grabber) transparent;
  }
  .rail__scroll {
    padding-bottom: var(--space-3);
  }
  .reopen {
    position: absolute;
    left: var(--panel-inset);
    top: var(--panel-inset);
    z-index: var(--z-ui);
  }
  .search {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: var(--control-height);
    flex: none;
    margin: 0 var(--space-3) var(--space-2);
    padding: 0 var(--space-3);
    border-radius: var(--radius-2);
    background: var(--surface-field);
    color: var(--text-muted);
  }
  .search:focus-within {
    outline: var(--border-width-focus) solid var(--focus-ring);
    color: var(--text-main);
  }
  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: 0;
    background: none;
    color: var(--text-main);
  }
  .search input::placeholder {
    color: var(--text-muted);
    opacity: 1;
  }
  .caption {
    padding: var(--space-3) var(--space-5) var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: 500;
    color: var(--text-muted);
  }
  .caption--columns {
    display: flex;
    justify-content: space-between;
    padding-right: 6.25rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: calc(100% - 2 * var(--space-2));
    height: var(--control-height);
    margin: 0 var(--space-2);
    padding: 0 var(--space-3);
    border-radius: var(--radius-2);
    font-weight: 500;
  }
  .row.is-on,
  .star.is-on {
    background: var(--surface-selected);
  }
  .row__name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row__value {
    font-weight: 400;
    color: var(--text-muted);
  }
  .empty {
    padding: var(--space-2) var(--space-5);
    color: var(--text-soft);
  }

  /* Angaben rechts */
  .details {
    right: var(--panel-inset);
    top: var(--panel-inset);
    width: var(--panel-width);
    max-height: calc(100% - 4.5rem - 3 * var(--panel-inset));
    display: flex;
    flex-direction: column;
    padding-bottom: var(--space-2);
  }
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: var(--space-4) var(--space-2) 0 var(--space-5);
  }
  .head h1 {
    padding-top: var(--space-1);
    font-size: var(--font-size-xl);
    line-height: var(--line-height-title);
    font-weight: 700;
  }
  .lead {
    padding: var(--space-2) var(--space-5) 0;
    color: var(--text-soft);
  }
  .reference {
    margin: var(--space-4) var(--space-3) var(--space-1);
    padding: var(--space-3);
    border-radius: var(--radius-3);
    background: var(--surface-raised);
  }
  .reference figcaption {
    margin-bottom: var(--space-1);
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }
  .star {
    display: flex;
    align-items: center;
    height: 3rem;
    margin: 0 var(--space-2);
    border-radius: var(--radius-2);
  }
  .star__name {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding-left: var(--space-3);
    border-radius: var(--radius-2);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .star__distance {
    padding: 0 var(--space-2);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .star__here {
    width: calc(2 * var(--control-height));
    font-size: var(--font-size-sm);
    font-weight: 600;
    text-align: center;
    color: var(--accent);
  }
  .link {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--control-height);
    flex: none;
    margin: 0 var(--space-2);
    padding: 0 var(--space-3);
    border-radius: var(--radius-2);
    font-weight: 500;
    color: var(--text-soft);
  }

  /* Schalter für die Linien am Himmel */
  .toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    height: var(--control-height);
    margin: var(--space-1) var(--space-3) 0;
    padding: 0 var(--space-2);
    border-radius: var(--radius-2);
    font-weight: 500;
  }
  .toggle__track {
    width: 2.25rem;
    height: 1.25rem;
    padding: 0.1875rem;
    border-radius: 1rem;
    background: var(--grabber);
  }
  .toggle__track::before {
    content: "";
    display: block;
    width: 0.875rem;
    height: 0.875rem;
    border-radius: 50%;
    background: var(--text-main);
    transition: transform 0.15s ease;
  }
  .toggle[aria-checked="true"] .toggle__track {
    background: var(--accent);
  }
  .toggle[aria-checked="true"] .toggle__track::before {
    background: var(--text-on-accent);
    transform: translateX(1rem);
  }
  @media (prefers-reduced-motion: reduce) {
    .toggle__track::before {
      transition: none;
    }
  }

  /* Knöpfe */
  .icon-button {
    display: grid;
    place-items: center;
    width: var(--control-height);
    height: var(--control-height);
    flex: none;
    border-radius: var(--radius-2);
    color: var(--text-soft);
  }
  .icon-button--accent {
    color: var(--accent);
  }
  .button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    height: var(--control-height);
    padding: 0 var(--space-4);
    border-radius: var(--radius-2);
    background: var(--surface-button);
    font-weight: 600;
    white-space: nowrap;
  }
  .button--primary {
    flex: 1;
    background: var(--accent);
    color: var(--text-on-accent);
  }
  .button--primary:focus-visible {
    outline-color: var(--text-main);
    outline-offset: var(--border-width-focus);
  }
  .segment {
    display: flex;
    height: var(--control-height);
    padding: var(--space-1);
    border-radius: var(--radius-2);
    background: var(--surface-field);
  }
  .segment button {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    border-radius: var(--space-2);
    font-weight: 500;
    color: var(--text-muted);
  }
  .segment .is-on {
    background: var(--surface-active);
    color: var(--text-main);
  }

  /* Standort unten */
  .location {
    left: calc(var(--rail-width) + 2 * var(--panel-inset));
    bottom: var(--panel-inset);
    height: 4.5rem;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-3) 0 var(--space-2);
    white-space: nowrap;
  }
  .location--wide {
    left: var(--panel-inset);
  }
  .location__place {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 3.5rem;
    padding: 0 var(--space-3);
    border-radius: var(--radius-2);
    font-size: var(--font-size-md);
    font-weight: 600;
  }
  .location__place small {
    display: block;
    font-size: var(--font-size-sm);
    font-weight: 400;
    color: var(--text-muted);
  }
  .dot {
    width: var(--space-3);
    height: var(--space-3);
    flex: none;
    border-radius: 50%;
    background: var(--sun);
  }
  .dot--star {
    background: var(--star);
  }

  /* Karte eines Sterns */
  .card {
    left: 0;
    top: 0;
    z-index: var(--z-card);
    width: var(--card-width);
    padding: var(--space-4);
  }
  .card h1 {
    font-size: 1.375rem;
    line-height: var(--line-height-title);
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-2) var(--space-3);
    margin: var(--space-3) 0 var(--space-4);
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    font-weight: 500;
    text-align: right;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
  }
  .actions .button:only-child {
    flex: 1;
  }

  /* Handyfassung */
  .is-mobile {
    font-size: 1rem;
  }
  .topbar {
    position: absolute;
    z-index: var(--z-ui);
    left: var(--space-3);
    right: var(--space-3);
    top: calc(var(--space-3) + env(safe-area-inset-top));
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }
  .topbar__actions {
    display: flex;
    gap: var(--space-2);
  }
  .chip {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 3rem;
    padding: 0 var(--space-4);
    border: var(--border-width) solid var(--border-panel);
    border-radius: var(--radius-3);
    background: var(--surface-panel);
    font-weight: 600;
    pointer-events: auto;
  }
  .topbar .chip:first-child:not(.chip--icon) {
    min-width: 0;
  }
  .chip__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .topbar {
    gap: var(--space-2);
  }
  .chip--icon {
    flex: none;
    width: 3rem;
    padding: 0;
    justify-content: center;
  }
  .chip.is-on {
    background: var(--surface-active);
  }
  .sheet {
    left: 0;
    right: 0;
    bottom: 0;
    max-height: 60%;
    display: flex;
    flex-direction: column;
    border-width: var(--border-width) 0 0;
    border-radius: var(--radius-5) var(--radius-5) 0 0;
    padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom));
  }
  .sheet__grab {
    display: grid;
    place-items: center;
    flex: none;
    height: var(--space-6);
  }
  .sheet__grab span {
    width: 2.25rem;
    height: var(--space-1);
    border-radius: var(--space-1);
    background: var(--grabber);
  }
  .sheet .head {
    align-items: center;
    min-height: var(--control-height);
    padding-top: 0;
  }
  .sheet .head h1 {
    padding: 0;
    font-size: 1.5rem;
  }
  .sheet .lead {
    padding: 0 var(--space-5) var(--space-2);
  }
  .sheet .segment--wide {
    margin: var(--space-1) var(--space-4) var(--space-3);
    flex: none;
  }
  .sheet__scroll--stars {
    max-height: 9rem;
  }
  .sheet__body,
  .sheet__foot {
    padding: 0 var(--space-4);
  }
  .sheet__body dl {
    margin: var(--space-2) var(--space-1) var(--space-4);
  }
  .sheet__foot {
    display: flex;
    gap: var(--space-2);
    padding-top: var(--space-3);
  }
  .sheet__foot .button {
    flex: 1;
    padding: 0 var(--space-2);
    height: 3rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-2);
    max-height: 13.5rem;
    padding: 0 var(--space-4);
    overflow-y: auto;
  }
  .cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    width: 100%;
    height: 6.5rem;
    border-radius: var(--radius-3);
    background: var(--surface-raised);
    font-size: 0.875rem;
    font-weight: 500;
  }
  /* Hover nur mit Maus, sonst bleibt er nach dem Tippen stehen */
  @media (hover: hover) {
    .row:hover,
    .star:hover {
      background: var(--surface-hover);
    }
    .link:hover {
      background: var(--surface-hover);
    }
    .icon-button:hover {
      background: var(--surface-button);
    }
    .button:hover {
      background: var(--surface-button-hover);
    }
    .button--primary:hover {
      background: var(--text-main);
    }
    .location__place:hover {
      background: var(--surface-hover);
    }
    .cell:hover {
      background: var(--surface-selected);
    }
  }

  /* Schmale Fenster: Knöpfe unten nur mit Symbol */
  @media (max-width: 72rem) {
    .location .button span {
      display: none;
    }
  }
</style>
