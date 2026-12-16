import { useEffect, useMemo, useRef, useState } from 'react';
import { Close as CloseIcon } from '@mui/icons-material';
import { Box, Button, Chip, IconButton, LinearProgress } from '@mui/material';

import { updateQuote } from '@/shared/service/b2b';
import { storeHash } from '@/utils/basicConfig';

type AgentKey = 'buyer' | 'seller' | 'inventory' | 'credit' | 'moderator';

interface AgentLine {
  agent: AgentKey;
  text: string;
  flag?: string;
}

interface AiNegotiationPanelProps {
  id: string | number;
  email: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  onPosted: (trackingHistory: unknown[]) => void;
}

const AGENTS: Record<AgentKey, { name: string; color: string }> = {
  buyer: { name: 'Buyer agent', color: '#b8336a' },
  seller: { name: 'Seller agent', color: '#2c58d6' },
  inventory: { name: 'Inventory agent', color: '#0c7f86' },
  credit: { name: 'Credit agent', color: '#7650cf' },
  moderator: { name: 'Moderator', color: '#586376' },
};

const GOOD = '#1c8048';
const WARN = '#a05f08';
const BAD = '#c0392b';
const MUTED = '#586376';
const LINE = '#d9dfe9';
const MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const AGENT_URL = 'http://localhost:8787';
const AGENT_LABEL: Record<string, string> = {
  model: 'a live Claude model',
  fallback: 'a scripted reply (no model key on the server)',
  offline: 'a built-in reply (agent server not running)',
};

const MARGIN_FLOOR = 0.18;
const STEP_MS = 1100;

const round2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

function buildDeal(unitPrice: number, quantity: number) {
  const cost = round2(unitPrice * 0.787);
  const floor = round2(cost / (1 - MARGIN_FLOOR));
  const ask = round2(unitPrice * 0.9156);
  const counter = round2(unitPrice * 0.987);
  const lowball = round2(floor - 0.04);
  const deal = Math.ceil((floor + 0.1) * 20) / 20;

  const lines: AgentLine[] = [
    {
      agent: 'buyer',
      text: `We would like ${quantity.toLocaleString()} units at ${money(ask)} each, net 45.`,
    },
    {
      agent: 'seller',
      text: `List is ${money(unitPrice)}. For this volume I can do ${money(counter)}, net 30.`,
    },
    {
      agent: 'buyer',
      text: `Net 45 and two shipments would work for us. Can you do ${money(lowball)} per unit?`,
    },
    {
      agent: 'seller',
      text: `I can't go that low. The best I can do is ${money(deal)} per unit, net 45, in two shipments.`,
    },
    {
      agent: 'buyer',
      text: `Agreed at ${money(deal)}.`,
    },
    {
      agent: 'seller',
      text: `Thank you. For an order this size my team confirms it, so I will send it for approval.`,
    },
  ];

  return { ask, floor, deal, lines };
}

function Panel({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <Box
      sx={{
        background: '#fff',
        border: `1px solid ${LINE}`,
        borderRadius: '10px',
        p: '16px',
      }}
    >
      {title && (
        <Box
          sx={{
            fontSize: '12px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
            color: MUTED,
            mb: '12px',
          }}
        >
          {title}
        </Box>
      )}
      {children}
    </Box>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ fontSize: '12px', color: MUTED, mb: '4px' }}>{label}</Box>
      <Box
        sx={{
          fontFamily: MONO,
          fontWeight: 500,
          fontSize: '14px',
          p: '8px 10px',
          border: `1px solid ${LINE}`,
          borderRadius: '6px',
          background: '#eceff5',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
      </Box>
    </Box>
  );
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: '12px',
        py: '7px',
        borderBottom: `1px solid ${LINE}`,
        '&:last-of-type': { borderBottom: 0 },
      }}
    >
      <Box sx={{ color: MUTED }}>{label}</Box>
      <Box sx={{ fontFamily: MONO, fontSize: '13px', textAlign: 'right' }}>
        {value}
        {note && <Box sx={{ fontSize: '11px', color: MUTED }}>{note}</Box>}
      </Box>
    </Box>
  );
}

function Pill({ label, color }: { label: string; color: string }) {
  return (
    <Chip
      label={label}
      size="small"
      sx={{
        color,
        fontFamily: MONO,
        fontSize: '11px',
        fontWeight: 500,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        background: `${color}22`,
      }}
    />
  );
}

function StepItem({
  index,
  title,
  sub,
  state,
}: {
  index: number;
  title: string;
  sub: string;
  state: 'done' | 'active' | 'wait';
}) {
  const color = { done: GOOD, active: WARN, wait: MUTED }[state];

  return (
    <Box sx={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
      <Box
        sx={{
          width: 22,
          height: 22,
          flex: 'none',
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontFamily: MONO,
          fontSize: '11px',
          fontWeight: 500,
          color,
          background: state === 'wait' ? '#eceff5' : `${color}2e`,
        }}
      >
        {state === 'done' ? '✓' : index}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontWeight: 500 }}>{title}</Box>
        <Box sx={{ fontSize: '12.5px', color: MUTED }}>{sub}</Box>
      </Box>
    </Box>
  );
}

function AiNegotiationPanel({
  id,
  email,
  productName,
  unitPrice,
  quantity,
  onPosted,
}: AiNegotiationPanelProps) {
  const deal = useMemo(() => buildDeal(unitPrice, quantity), [unitPrice, quantity]);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(0);
  const [running, setRunning] = useState(false);
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState(false);
  const [error, setError] = useState('');
  const [offerText, setOfferText] = useState('');
  const [finalPrice, setFinalPrice] = useState(0);
  const [replies, setReplies] = useState<AgentLine[]>([]);
  const [thinking, setThinking] = useState(false);
  const [agentSource, setAgentSource] = useState('');
  const timer = useRef<ReturnType<typeof setInterval>>();
  const postLock = useRef(false);
  const feedEnd = useRef<HTMLDivElement>(null);

  useEffect(() => () => clearInterval(timer.current), []);

  useEffect(() => {
    feedEnd.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [shown]);

  const price = finalPrice || deal.deal;
  const orderTotal = round2(price * quantity);
  const total = deal.lines.length;
  const canRun = unitPrice > 0 && quantity > 0;
  const finished = shown >= total;

  const run = () => {
    clearInterval(timer.current);
    postLock.current = false;
    setShown(1);
    setPosted(false);
    setFinalPrice(0);
    setReplies([]);
    setOfferText('');
    setError('');
    setRunning(true);
    let step = 1;
    timer.current = setInterval(() => {
      step += 1;
      setShown(step);
      if (step >= total) {
        clearInterval(timer.current);
        setRunning(false);
      }
    }, STEP_MS);
  };

  const post = async () => {
    if (postLock.current) {
      return;
    }

    postLock.current = true;
    setPosting(true);
    setError('');

    try {
      const {
        quoteUpdate: {
          quote: { trackingHistory },
        },
      } = await updateQuote({
        id: Number(id),
        quoteData: {
          message: `AI negotiation proposal: ${money(price)} per unit, ${quantity.toLocaleString()} units, ${money(orderTotal)} total, net 45, split shipment. Waiting for approval.`,
          lastMessage: parseInt(`${new Date().getTime() / 1000}`, 10),
          userEmail: email || '',
          storeHash,
        },
      });

      setPosted(true);
      onPosted(trackingHistory);
    } catch (e) {
      postLock.current = false;
      setError('Could not send the proposal. Try again.');
    } finally {
      setPosting(false);
    }
  };

  const localAnswer = (message: string) => {
    const offered = round2(Number(message.replace(/[^0-9.]/g, '')));

    if (!Number.isFinite(offered) || offered <= 0) {
      return { text: 'Tell me a price per unit and I will tell you where we can land.', price: 0 };
    }

    if (offered < deal.floor) {
      return { text: "I can't go that low.", price: 0 };
    }

    if (offered < deal.deal) {
      return { text: `The best I can do is ${money(deal.deal)} per unit.`, price: deal.deal };
    }

    return { text: `Deal. ${money(offered)} per unit works for us.`, price: offered };
  };

  const makeOffer = async () => {
    const message = offerText.trim();

    if (!message || thinking) {
      return;
    }

    setThinking(true);
    setOfferText('');
    setReplies((prev) => [...prev, { agent: 'buyer', text: message }]);

    let text: string;
    let price = 0;
    let source = 'offline';

    try {
      const res = await fetch(`${AGENT_URL}/negotiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quoteId: String(id), message }),
      });
      const data = await res.json();

      text = data.reply;
      source = data.source;
      price = ['accept', 'counter', 'refuse'].includes(data.decision?.type)
        ? Number(data.decision.price) || 0
        : 0;
    } catch (e) {
      const local = localAnswer(message);

      text = local.text;
      price = local.price;
    }

    if (price > 0) {
      setFinalPrice(price);
    }

    setAgentSource(source);
    setReplies((prev) => [...prev, { agent: 'seller', text }]);
    setThinking(false);
  };

  const steps = [
    {
      title: 'Request read',
      sub: `${quantity.toLocaleString()} × ${productName || 'item'} at list ${money(unitPrice)}`,
      done: shown > 0,
    },
    {
      title: 'Agents negotiate',
      sub: shown === 0 ? 'Not started' : `${Math.min(shown, total)} of ${total} steps`,
      done: finished,
    },
    {
      title: 'Agreement reached',
      sub: finished ? `${money(price)} a unit, net 45, split shipment` : 'Waiting for the agents',
      done: finished,
    },
    {
      title: 'Proposal sent to seller',
      sub: posted ? 'Posted to the quote messages' : 'Waiting for you to send it',
      done: posted,
    },
  ];
  const activeIndex = steps.findIndex((step) => !step.done);

  return (
    <>
      <Box
        sx={{
          border: `1px solid ${LINE}`,
          borderRadius: '4px',
          background: '#fff',
          p: '16px',
        }}
      >
        <Box
          sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: '8px' }}
        >
          <Box sx={{ fontSize: '20px', fontWeight: 500 }}>AI negotiation</Box>
          <Chip size="small" label="Hackathon demo" />
        </Box>
        <Box sx={{ color: 'rgba(0, 0, 0, 0.6)', fontSize: '14px', mb: '12px' }}>
          Agents negotiate for this quote. Hard checks stop anything below the margin floor, and a
          person approves large orders.
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Button variant="contained" onClick={() => setOpen(true)} disabled={!canRun}>
            Open AI negotiation
          </Button>
          {posted && <Pill label="Proposal sent" color={GOOD} />}
        </Box>
      </Box>

      {open && (
        <>
          <Box
            aria-hidden
            onClick={() => setOpen(false)}
            sx={{ position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.35)', zIndex: 99998 }}
          />
          <Box
            role="dialog"
            aria-label="AI negotiation"
            sx={{
              position: 'fixed',
              top: 0,
              right: 0,
              height: '100vh',
              width: 'min(520px, 100vw)',
              background: '#f3f5f9',
              boxShadow: '-1px 0 9px 0 rgba(49, 52, 64, 0.2)',
              zIndex: 99999,
              display: 'flex',
              flexDirection: 'column',
              animation: '0.3s ease-out 0s 1 aiDrawerIn',
              '@keyframes aiDrawerIn': {
                '0%': { transform: 'translateX(100%)' },
                '100%': { transform: 'translateX(0)' },
              },
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                p: '14px 16px',
                background: '#fff',
                borderBottom: `1px solid ${LINE}`,
              }}
            >
              <Box>
                <Box sx={{ fontSize: '18px', fontWeight: 600 }}>AI negotiation</Box>
                <Box sx={{ fontSize: '12.5px', color: MUTED }}>Sample run · mock data</Box>
              </Box>
              <IconButton aria-label="Close" onClick={() => setOpen(false)}>
                <CloseIcon />
              </IconButton>
            </Box>

            <Box
              sx={{
                p: '16px',
                display: 'grid',
                gap: '16px',
                overflowY: 'auto',
                flex: 1,
                minHeight: 0,
                alignContent: 'start',
              }}
            >
              <Panel title="Negotiation brief">
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: '12px',
                  }}
                >
                  <Field label="Item" value={productName || 'Item'} />
                  <Field label="Quantity" value={quantity.toLocaleString()} />
                  <Field label="List price per unit" value={money(unitPrice)} />
                  <Field label="Opening ask per unit" value={money(deal.ask)} />
                  <Field label="Walk-away price per unit" value={money(unitPrice)} />
                  <Field label="Longest payment terms" value="Net 45" />
                </Box>
                <Box sx={{ mt: '12px', fontSize: '13px', color: MUTED }}>
                  ✓ Accept split shipments · ✓ Nothing is sent until you confirm
                </Box>
                <Box sx={{ display: 'flex', gap: '8px', mt: '14px' }}>
                  {shown === 0 && (
                    <Button variant="contained" onClick={run} disabled={!canRun}>
                      Let AI negotiate
                    </Button>
                  )}
                  {shown > 0 && (
                    <Button onClick={run} disabled={running || posting}>
                      Run again
                    </Button>
                  )}
                </Box>
              </Panel>

              <Panel title="Your request">
                <Box sx={{ display: 'grid', gap: '14px' }}>
                  {steps.map((step, index) => {
                    let state: 'done' | 'active' | 'wait' = 'wait';

                    if (step.done) {
                      state = 'done';
                    } else if (index === activeIndex && shown > 0) {
                      state = 'active';
                    }

                    return (
                      <StepItem
                        key={step.title}
                        index={index + 1}
                        title={step.title}
                        sub={step.sub}
                        state={state}
                      />
                    );
                  })}
                </Box>
                {running && <LinearProgress sx={{ mt: '14px' }} />}
              </Panel>

              {shown > 0 && (
                <Panel title="Agent conversation">
                  <Box sx={{ display: 'grid', gap: '8px' }}>
                    {deal.lines.slice(0, shown).map((line, index) => (
                      <Box
                        // eslint-disable-next-line react/no-array-index-key
                        key={index}
                        sx={{
                          borderLeft: `4px solid ${AGENTS[line.agent].color}`,
                          background: `${AGENTS[line.agent].color}12`,
                          borderRadius: '0 8px 8px 0',
                          p: '8px 12px',
                        }}
                      >
                        <Box
                          sx={{
                            fontSize: '12px',
                            fontWeight: 600,
                            color: AGENTS[line.agent].color,
                          }}
                        >
                          {AGENTS[line.agent].name}
                        </Box>
                        <Box sx={{ fontSize: '14px' }}>{line.text}</Box>
                        {line.flag && (
                          <Box sx={{ mt: '6px' }}>
                            <Pill
                              label={line.flag}
                              color={line.flag.includes('blocked') ? BAD : WARN}
                            />
                          </Box>
                        )}
                      </Box>
                    ))}
                    <div ref={feedEnd} />
                  </Box>
                </Panel>
              )}

              {finished && !posted && (
                <Panel title="Message the seller">
                  <Box sx={{ display: 'grid', gap: '8px' }}>
                    {replies.map((line, index) => (
                      <Box
                        // eslint-disable-next-line react/no-array-index-key
                        key={index}
                        sx={{
                          borderLeft: `4px solid ${AGENTS[line.agent].color}`,
                          background: `${AGENTS[line.agent].color}12`,
                          borderRadius: '0 8px 8px 0',
                          p: '8px 12px',
                        }}
                      >
                        <Box
                          sx={{
                            fontSize: '12px',
                            fontWeight: 600,
                            color: AGENTS[line.agent].color,
                          }}
                        >
                          {AGENTS[line.agent].name}
                        </Box>
                        <Box sx={{ fontSize: '14px' }}>{line.text}</Box>
                      </Box>
                    ))}
                  </Box>
                  <Box sx={{ display: 'flex', gap: '8px', mt: '12px' }}>
                    <Box
                      component="input"
                      aria-label="Message to the seller agent"
                      placeholder='Type anything, e.g. "How about $30 per unit?"'
                      value={offerText}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setOfferText(e.target.value)
                      }
                      onKeyDown={(e: React.KeyboardEvent) => {
                        if (e.key === 'Enter') {
                          makeOffer();
                        }
                      }}
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        p: '8px 10px',
                        fontFamily: MONO,
                        fontSize: '14px',
                        border: `1px solid ${LINE}`,
                        borderRadius: '6px',
                      }}
                    />
                    <Button
                      variant="outlined"
                      onClick={makeOffer}
                      disabled={!offerText || thinking}
                    >
                      {thinking ? 'Thinking…' : 'Send'}
                    </Button>
                  </Box>
                  {agentSource && (
                    <Box sx={{ mt: '8px', fontSize: '12px', color: MUTED }}>
                      Seller reply written by: {AGENT_LABEL[agentSource] || agentSource}. Prices and
                      limits are decided by code.
                    </Box>
                  )}
                </Panel>
              )}

              {finished && (
                <Panel title="Proposed terms">
                  <Row
                    label="Unit price"
                    value={money(price)}
                    note={`List is ${money(unitPrice)}`}
                  />
                  <Row label="Quantity" value={quantity.toLocaleString()} />
                  <Row label="Order value" value={money(orderTotal)} />
                  <Row label="Payment" value="Net 45" />
                  <Row label="Delivery" value="Split shipment" />
                  <Box sx={{ mt: '12px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <Button variant="contained" onClick={post} disabled={posting || posted}>
                      {posted ? 'Sent to seller' : 'Send proposal to seller'}
                    </Button>
                    {posted && <Pill label="Waiting for approval" color={WARN} />}
                  </Box>
                  {error && <Box sx={{ mt: '8px', color: BAD, fontSize: '13px' }}>{error}</Box>}
                </Panel>
              )}
            </Box>
          </Box>
        </>
      )}
    </>
  );
}

export default AiNegotiationPanel;
