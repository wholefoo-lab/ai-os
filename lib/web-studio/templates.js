// lib/web-studio/templates.js
// ============================================================
//  Curated built-in Web Studio starter templates. A "template" is just a Web Studio PLAN (the same
//  JSON shape web-studio-lead emits: siteName/tokens/nav/footer/pages[].sections[]). When an operator
//  picks one to start a new site, the plan is fed to web-studio-lead as a structure to ANCHOR to — the
//  agents still run and tailor copy + design to the operator's brief (see pipeline.planPrompt's
//  templateRefBlock). So template copy here is intentionally generic-but-real scaffolding, not final
//  output; the section TYPES and page STRUCTURE are the load-bearing part.
//
//  IDs are prefixed 'builtin:' so they never collide with the uuid ids of user-saved templates, and so
//  the API/UI can treat built-ins as read-only (not deletable). Allowed section types are whatever
//  the renderer's SECTIONS map implements, minus `answer`/`sources` — currently in use across these
//  templates: hero, features, prose, cta, contact, faq, steps, stats, testimonials. The renderer
//  additionally supports `answer` (a short direct-answer block, heading + body) and `sources` (a
//  numbered citations list, heading + items of {title, url}) — both human-authored only, never in
//  planPrompt's allowed types or a BUILTIN_TEMPLATES plan, since a template-supplied Q&A or citation
//  would read as fabricated content.
// ============================================================

const BUILTIN_TEMPLATES = [
  {
    id: 'builtin:saas-landing',
    name: 'SaaS Landing',
    category: 'SaaS Product',
    description: 'Single-page product launch: hero, feature grid, and a closing call to action.',
    plan: {
      siteName: 'Your Product',
      tokens: { brand: '#4f46e5', accent: '#06b6d4', ink: '#0f172a', paper: '#ffffff', fontDisplay: "'Inter', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Features', href: '/#features' }, { label: 'Get started', href: '/#contact' }],
      footer: '© 2026 Your Product. All rights reserved.',
      pages: [
        { path: '/', title: 'Home', description: 'The fastest way to do the thing your product does — built for teams who care about outcomes.', sections: [
          { type: 'hero', heading: 'Ship faster with one clear tool', subheading: 'Replace the sprawl of point solutions with a single workspace your whole team actually uses.', cta: { label: 'Start free', href: '/#contact' } },
          { type: 'features', heading: 'Everything you need, nothing you don’t', items: [
            { title: 'Fast setup', body: 'Be up and running in minutes — no migration project required.' },
            { title: 'Built to scale', body: 'From your first project to your thousandth, performance stays steady.' },
            { title: 'Team-friendly', body: 'Roles, sharing, and audit trails so everyone stays in sync.' },
          ] },
          { type: 'cta', heading: 'Ready when you are', subheading: 'Start free today — no credit card, cancel anytime.', cta: { label: 'Create your account', href: '/#contact' } },
        ] },
      ],
    },
  },
  {
    id: 'builtin:business',
    name: 'Business / Agency',
    category: 'Business',
    description: 'Home + Services + Contact — a credible multi-page presence for a service business.',
    plan: {
      siteName: 'Your Company',
      tokens: { brand: '#0f766e', accent: '#f59e0b', ink: '#1c1917', paper: '#fafaf9', fontDisplay: "'Poppins', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Home', href: '/' }, { label: 'Services', href: '/services' }, { label: 'Contact', href: '/contact' }],
      footer: '© 2026 Your Company.',
      pages: [
        { path: '/', title: 'Home', description: 'Practical, dependable service from a team that shows up and gets it done.', sections: [
          { type: 'hero', heading: 'Work with a team that delivers', subheading: 'Clear communication, honest pricing, and results you can point to.', cta: { label: 'Get a quote', href: '/contact' } },
          { type: 'features', heading: 'What we do well', items: [
            { title: 'Consultation', body: 'We start by understanding what success looks like for you.' },
            { title: 'Execution', body: 'A defined plan, steady updates, and work done right the first time.' },
            { title: 'Support', body: 'We stay available after the work ships — you’re not on your own.' },
          ] },
        ] },
        { path: '/services', title: 'Services', description: 'A closer look at how we help and what each engagement includes.', sections: [
          { type: 'prose', heading: 'Our services', body: 'Describe each core service, who it’s for, and what a typical engagement looks like from first call to final delivery.' },
          { type: 'cta', heading: 'Not sure where to start?', subheading: 'Tell us about your project and we’ll point you in the right direction.', cta: { label: 'Contact us', href: '/contact' } },
        ] },
        { path: '/contact', title: 'Contact', description: 'Get in touch to discuss your project — we reply within one business day.', sections: [
          { type: 'contact', heading: 'Let’s talk', subheading: 'Send a message and we’ll get back to you within one business day.' },
        ] },
      ],
    },
  },
  {
    id: 'builtin:portfolio',
    name: 'Portfolio',
    category: 'Portfolio',
    description: 'A clean personal or studio portfolio: intro hero, selected work, and contact.',
    plan: {
      siteName: 'Your Name',
      tokens: { brand: '#111827', accent: '#ec4899', ink: '#111827', paper: '#ffffff', fontDisplay: "'Fraunces', Georgia, serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Work', href: '/#work' }, { label: 'Contact', href: '/#contact' }],
      footer: '© 2026 Your Name.',
      pages: [
        { path: '/', title: 'Home', description: 'Selected work and a short introduction — available for new projects.', sections: [
          { type: 'hero', heading: 'Designer & maker', subheading: 'I help brands look and feel like themselves. Currently taking on select projects.', cta: { label: 'See the work', href: '/#work' } },
          { type: 'features', heading: 'Selected work', items: [
            { title: 'Project One', body: 'A one-line description of the project and the outcome it drove.' },
            { title: 'Project Two', body: 'What you made, for whom, and why it mattered.' },
            { title: 'Project Three', body: 'A short, concrete result — the kind a client would brag about.' },
          ] },
          { type: 'contact', heading: 'Start a project', subheading: 'Tell me what you’re working on and I’ll get back to you.' },
        ] },
      ],
    },
  },
  {
    id: 'builtin:restaurant',
    name: 'Restaurant / Local',
    category: 'Restaurant / Local',
    description: 'Warm single-page local business site: hero, highlights, and where to find you.',
    plan: {
      siteName: 'Your Restaurant',
      tokens: { brand: '#7c2d12', accent: '#ca8a04', ink: '#292524', paper: '#fffbeb', fontDisplay: "'Playfair Display', Georgia, serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Menu', href: '/#menu' }, { label: 'Visit', href: '/#contact' }],
      footer: '© 2026 Your Restaurant.',
      pages: [
        { path: '/', title: 'Home', description: 'Seasonal food, a warm room, and a welcome that keeps regulars coming back.', sections: [
          { type: 'hero', heading: 'Good food, made with care', subheading: 'A neighborhood table for everyday meals and small celebrations alike.', cta: { label: 'See the menu', href: '/#menu' } },
          { type: 'features', heading: 'What we’re known for', items: [
            { title: 'Seasonal menu', body: 'Dishes that change with what’s fresh and local.' },
            { title: 'Warm room', body: 'A comfortable space for a quick lunch or a long dinner.' },
            { title: 'Easy to visit', body: 'Walk-ins welcome; reservations for larger parties.' },
          ] },
          { type: 'contact', heading: 'Find us', subheading: 'Hours, address, and how to reach us for reservations.' },
        ] },
      ],
    },
  },
  {
    id: 'builtin:event',
    name: 'Event',
    category: 'Event',
    description: 'A focused event page: what/when/where hero, agenda highlights, and a register CTA.',
    plan: {
      siteName: 'Your Event',
      tokens: { brand: '#1d4ed8', accent: '#db2777', ink: '#0f172a', paper: '#ffffff', fontDisplay: "'Space Grotesk', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Agenda', href: '/#agenda' }, { label: 'Register', href: '/#contact' }],
      footer: '© 2026 Your Event.',
      pages: [
        { path: '/', title: 'Home', description: 'One day, one place — the event for people who care about this topic.', sections: [
          { type: 'hero', heading: 'The event for [your audience]', subheading: 'A full day of talks, workshops, and the people you want to meet. [Date] · [City].', cta: { label: 'Register now', href: '/#contact' } },
          { type: 'features', heading: 'On the agenda', items: [
            { title: 'Keynotes', body: 'Big-picture talks from people worth listening to.' },
            { title: 'Workshops', body: 'Hands-on sessions you’ll actually use on Monday.' },
            { title: 'Networking', body: 'Structured time to meet peers, not just collect cards.' },
          ] },
          { type: 'cta', heading: 'Seats are limited', subheading: 'Register today to lock in your spot and early-bird pricing.', cta: { label: 'Get your ticket', href: '/#contact' } },
        ] },
      ],
    },
  },
  {
    id: 'builtin:knowledge-base',
    name: 'Knowledge Base',
    category: 'Docs / Knowledge Base',
    description: 'A searchable home for help docs: top topics, common questions, and a way to reach support.',
    plan: {
      siteName: 'Your Knowledge Base',
      tokens: { brand: '#2563eb', accent: '#0ea5e9', ink: '#0f172a', paper: '#ffffff', fontDisplay: "'Inter', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Topics', href: '/#topics' }, { label: 'Support', href: '/#contact' }],
      footer: '© 2026 Your Knowledge Base.',
      pages: [
        { path: '/', title: 'Home', description: 'Search our guides and FAQs, or reach a real person when you need one.', sections: [
          { type: 'hero', heading: 'Find answers fast', subheading: 'Browse guides by topic or search for what you need — and reach a real person when you can’t find it.', cta: { label: 'Browse topics', href: '/#topics' } },
          { type: 'features', heading: 'Browse by topic', items: [
            { title: 'Getting Started', body: 'Account setup, first steps, and the basics everyone should know.' },
            { title: 'Account & Billing', body: 'Plans, invoices, payment methods, and managing your subscription.' },
            { title: 'Troubleshooting', body: 'Fixes for the problems people run into most often.' },
          ] },
          { type: 'faq', heading: 'Common questions', items: [
            { q: 'How do I find the right article?', a: 'Use the search bar or browse by topic above — articles are grouped by the task you’re trying to do.' },
            { q: 'How often is this updated?', a: 'We update articles whenever the product changes, and review the most-read ones regularly.' },
            { q: 'What if I can’t find what I need?', a: 'Reach out to support below — we’ll help directly, and we often turn the answer into a new article.' },
          ] },
          { type: 'cta', heading: 'Still stuck?', subheading: 'Our support team is happy to help with anything the docs don’t cover.', cta: { label: 'Contact support', href: '/#contact' } },
        ] },
      ],
    },
  },
  {
    id: 'builtin:case-study',
    name: 'Case Study',
    category: 'Case Study / Results',
    description: 'Home + Results — a client story with headline metrics, the process, and a quote.',
    plan: {
      siteName: 'Your Case Study',
      tokens: { brand: '#1e293b', accent: '#14b8a6', ink: '#0f172a', paper: '#ffffff', fontDisplay: "'Space Grotesk', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Results', href: '/results' }, { label: 'Contact', href: '/#contact' }],
      footer: '© 2026 Your Case Study.',
      pages: [
        { path: '/', title: 'Home', description: 'How [Client Name] achieved [outcome] — the challenge, the approach, and the results.', sections: [
          { type: 'hero', heading: 'How [Client Name] achieved [outcome]', subheading: 'A look at the challenge they faced, the approach we took, and the results that followed.', cta: { label: 'See the results', href: '/results' } },
          { type: 'stats', heading: 'The headline numbers', items: [
            { value: '[X]%', label: 'faster turnaround' },
            { value: '[X]%', label: 'cost reduction' },
            { value: '[X] weeks', label: 'time to launch' },
          ] },
          { type: 'steps', heading: 'How we got there', items: [
            { title: 'Discovery', body: 'Understood the current state, the constraints, and what success needed to look like.' },
            { title: 'Build', body: 'Delivered the work in stages, with regular check-ins along the way.' },
            { title: 'Results', body: 'Measured the outcome against the original goal and handed off what we learned.' },
          ] },
          { type: 'cta', heading: 'Want results like this?', subheading: 'Tell us about your project and we’ll show you how we’d approach it.', cta: { label: 'Start your project', href: '/#contact' } },
        ] },
        { path: '/results', title: 'Results', description: 'The full story behind the numbers, plus what the client had to say.', sections: [
          { type: 'prose', heading: 'The full story', body: 'Describe the starting point in detail — what wasn’t working and why it mattered — then walk through the approach taken and the specific changes that drove the result above.' },
          { type: 'testimonials', heading: 'What the client said', items: [
            { quote: 'They understood the problem quickly and delivered exactly what we needed.', name: '[Client Contact]', role: '[Title], [Company]' },
          ] },
        ] },
      ],
    },
  },
  {
    id: 'builtin:local-service',
    name: 'Local Service Pro',
    category: 'Local Service',
    description: 'A single-page site for a local service business: what you offer, how it works, and a way to request service.',
    plan: {
      siteName: 'Your Local Service',
      tokens: { brand: '#15803d', accent: '#ea580c', ink: '#1c1917', paper: '#ffffff', fontDisplay: "'Poppins', system-ui, sans-serif", fontBody: "'Inter', system-ui, sans-serif" },
      nav: [{ label: 'Services', href: '/#services' }, { label: 'Get a quote', href: '/#contact' }],
      footer: '© 2026 Your Local Service.',
      pages: [
        { path: '/', title: 'Home', description: 'Reliable [service] for [city] and the surrounding area — request a free quote today.', sections: [
          { type: 'hero', heading: 'Reliable [service] for [city] and beyond', subheading: 'Licensed, insured, and local — serving the area for years with work you can count on.', cta: { label: 'Get a free quote', href: '/#contact' } },
          { type: 'features', heading: 'Services we offer', items: [
            { title: 'Service One', body: 'A short description of what this service covers and who it’s for.' },
            { title: 'Service Two', body: 'What’s included, and the kind of job this is the right fit for.' },
            { title: 'Service Three', body: 'Another core offering, described in plain terms.' },
          ] },
          { type: 'steps', heading: 'How it works', items: [
            { title: 'Call or request a quote', body: 'Tell us what you need — we’ll ask a few quick questions.' },
            { title: 'Get a clear price', body: 'No surprises: you’ll know the cost before we start.' },
            { title: 'We get it done', body: 'We show up on time and leave the place clean.' },
          ] },
          { type: 'contact', heading: 'Request service', subheading: 'Tell us what you need and where — we’ll get back to you with a quote.' },
        ] },
      ],
    },
  },
];

module.exports = { BUILTIN_TEMPLATES };
