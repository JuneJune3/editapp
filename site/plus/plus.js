// Pays for EditApp Plus, or a one-time tip, on our own page. The app opens it with a one-time pass, so there is nothing to sign in to.
(async () => {
  const API = 'https://editapp-ai.junejuneeditz.workers.dev', $ = id => document.getElementById(id)
  const say = (title, text) => { $('title').textContent = title; $('text').textContent = text; $('form').hidden = true }
  const link = (text, href, alt) => { const a = document.createElement('a'); a.className = alt ? 'button alt' : 'button'; a.href = href; a.textContent = text; $('buttons').append(a) }
  const ask = async (path, body) => { let r; try { r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) } catch { throw new Error('Couldn’t connect. Check your internet and reload this page.') } const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Something went wrong. Nothing was charged.'); return j }
  const q = new URLSearchParams(location.search), keep = { get: () => { try { return sessionStorage.getItem('from') } catch { return null } }, set: x => { try { sessionStorage.setItem('from', x) } catch {} } }
  const [pass, from, what] = location.hash.slice(1).split('.'), tip = /^\d+$/.test(what || '') ? what : '', every = ['week', 'month', 'year'].includes(what) ? what : 'month'; if (from) keep.set(from)
  // back to where they came from: the installed app, or the browser version
  const home = () => keep.get() === 'app' ? link('Back to EditApp', 'editapp://plus') : link('Back to EditApp', '/app/')

  // back from paying
  const session = q.get('done'), card = q.get('setup_intent')
  if (session || card) {
    history.replaceState(null, '', '/plus/'); say('One moment', 'Checking your payment.')
    try {
      for (let i = 0; i < 8; i++) {
        const r = await ask('/plus/done', card ? { card } : { session })
        if (r.state === 'active') { say(card ? 'Your new card works' : 'You have EditApp Plus', card ? 'The missed payment went through and Plus is back on.' : 'Your Plus effects and AI credits are ready. Go back to EditApp and keep editing.'); return home() }
        if (r.state === 'thanks') { say('Thank you!', `Your heart, app colors and AI credits are ready.${r.discount ? ' Your discount on EditApp Plus is on too.' : ''} Go back to EditApp to see them.`); return home() }
        if (r.state === 'open' || r.state === 'expired') { say('The payment didn’t go through', 'Nothing was charged. Open EditApp and try again.'); return home() }
        if (r.state === 'late') { say('That card didn’t work either', 'Your bank said no. Open EditApp and try another card.'); return home() }
        await new Promise(r => setTimeout(r, 2000))
      }
      say('Your payment is on its way', 'Some banks take a while. Everything turns on by itself as soon as it arrives.')
    } catch (e) { say('We couldn’t check your payment', e.message + ' If you paid, everything turns on by itself.') }
    return home()
  }

  if (!/^[0-9a-f]{48}$/.test(pass)) { say('Get EditApp Plus from the app', 'Open EditApp, tap your account, then Get Plus.'); return home() }
  try {
    const o = await ask('/plus/open', tip ? { pass, tip: Number(tip) } : { pass, every })
    if (o.mode === 'have') { say('You already have EditApp Plus', `It’s on for ${o.email}.`); return home() }
    if (!window.Stripe) throw new Error('The card box didn’t load. An ad blocker may be stopping it. Turn it off for this page and reload.')
    const css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim(), money = (o.amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    const appearance = { theme: 'night', variables: { colorPrimary: v('--accent') || '#ff8a73', colorBackground: v('--panel') || '#1b1c21', colorText: v('--text') || '#f2f1ee', borderRadius: '10px', fontSizeBase: '16px' } }
    const stripe = window.Stripe(o.pk), button = $('pay'), wrong = $('wrong'); let confirm
    $('email').textContent = o.email; $('credits').textContent = `${o.credits} every day`; $('what').textContent = `EditApp Plus, ${{ week: 'weekly', month: 'monthly', year: 'yearly' }[o.every] || 'monthly'}`; $('price').textContent = money
    if (o.off) { $('less').hidden = false; $('off').textContent = `${o.off}% off, every ${o.every}` }
    if (o.mode === 'tip') { document.title = 'Support EditApp'; $('title').textContent = 'Support EditApp'; $('what').textContent = 'One-time tip'; $('fx').hidden = true; $('credits').textContent = `${o.credits.toLocaleString('en-US')} to keep` }
    if (o.mode === 'card') {
      $('title').textContent = 'Update your card'; $('what').textContent = 'EditApp Plus, missed payment'; $('gets').hidden = $('fx').hidden = true
      const el = stripe.elements({ clientSecret: o.secret, appearance }); el.create('payment').mount('#card'); button.textContent = `Save card and pay ${money}`; button.disabled = false
      $('fine').textContent = 'We try the missed payment again with this card, and use it from now on.'
      confirm = () => stripe.confirmSetup({ elements: el, confirmParams: { return_url: location.origin + '/plus/' } }).then(r => r.error?.message)
    } else {
      const checkout = stripe.initCheckoutElementsSdk({ clientSecret: o.secret, elementsOptions: { appearance } })
      // what Stripe is about to charge is what we show
      const total = s => { $('price').textContent = s.total.total.amount; button.textContent = `Pay ${s.total.total.amount}${o.mode === 'tip' ? '' : ` a ${o.every}`}`; button.disabled = !s.canConfirm }
      checkout.on('change', total); checkout.createPaymentElement().mount('#card')
      const got = await checkout.loadActions(); if (got.type !== 'success') throw new Error(got.error?.message || 'The card box didn’t load. Reload this page.')
      total(got.actions.getSession())
      $('fine').textContent = o.mode === 'tip' ? 'One payment, not a subscription. It goes to the person who makes EditApp and helps pay for servers and AI. It’s a tip, not a charity donation, so it can’t be taken off your taxes.' : `Charged today and every ${o.every} until you cancel. Cancel any time in EditApp, under your account, and keep Plus until the ${o.every} you paid for is over.`
      confirm = () => got.actions.confirm().then(r => r.type === 'error' ? r.error.message : '')
    }
    $('text').textContent = ''; $('form').hidden = false
    // what they're about to get, moving, unless they asked their device for less motion
    if (o.mode !== 'tip' && o.mode !== 'card') { const show = $('show'); show.hidden = false; if (!matchMedia('(prefers-reduced-motion: reduce)').matches) show.play().catch(() => {}) }
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); if (button.disabled) return
      const was = button.textContent; button.disabled = true; button.textContent = 'Paying'; wrong.textContent = ''
      const bad = await confirm().catch(x => x.message); if (bad) { wrong.textContent = bad; button.textContent = was; button.disabled = false }
    })
  } catch (e) { say('This page didn’t open', e.message); home() }
})()
