export interface ToolMetadata {
  title?: string;
  description: string;
  required?: string[];
}

/**
 * Hand-written descriptions for the core and high-traffic tools. Everything
 * else falls back to the CLI's own about/long_about text.
 */
export const TOOL_METADATA: Record<string, ToolMetadata> = {
  'auth-list': {
    title: 'List stored Orderly accounts',
    description:
      'List stored API-key accounts: account ID, wallet address, network and public key. No secrets are returned. Call this first when the account is unknown or before authenticated calls; use an accountId from this list as the `account` argument on other tools.',
  },
  'wallet-create': {
    title: 'Create a wallet (onboarding step 1)',
    description:
      'Generate a new EVM or SOL wallet and store its private key in the OS keychain. Use this only when the user has no wallet to import; ask whether they want EVM or SOL first. Only the address is returned; the private key is never printed and never leaves the CLI process. The wallet is not tradeable until wallet_register and wallet_add_key run. To use an existing wallet instead, ask the user to run `orderly-trading-mcp setup` in a terminal.',
  },
  'wallet-register': {
    title: 'Register an account (onboarding step 2)',
    description:
      "Register the wallet with Orderly under a broker ID (for example \"demo\" on testnet). Use this after wallet_create to create the account record on the exchange and get the account ID. Requires the wallet address from wallet_create. Ask the user for the broker ID; do not invent one.",
  },
  'wallet-add-key': {
    title: 'Issue an API key (onboarding step 3)',
    description:
      'Create an Orderly API key for the wallet, store it in the OS keychain and return the public key plus the accountId used by every other tool. Use this after wallet_register to make the account usable. Only read and trading scope can be granted through the MCP; asset (withdrawal) scope must be added with the CLI directly. Requires the wallet address and, for a new account, the broker ID.',
  },
  'account-balance': {
    title: 'Get account balance',
    description:
      "Show the account's token holdings (USDC balance, frozen amount, isolated margin). Use it to check available funds before sizing an order or funding flows; use positions_list for account value, free collateral and margin ratios. Read-only.",
  },
  'positions-list': {
    title: 'List open positions',
    description:
      'List open positions plus account value, free collateral and margin ratios. Use it to review exposure and margin before placing, sizing or closing an order. Use product_type=BINARY for Orderly Predict positions (positive quantity is UP, negative is DOWN). Position quantities can lag a moment after a fill; re-read before closing or sizing a new order.',
  },
  'order-list': {
    title: 'List orders',
    description:
      'List orders, defaulting to open/incomplete orders. Filter by symbol, status, side, order_type or product_type; set all=true to include completed orders. Use it to check working orders before placing or cancelling; use order_get via orderly_run for one specific order.',
  },
  'market-price': {
    title: 'Get market price',
    description:
      'Get index price, mark price, 24h statistics, funding and open interest for one symbol (e.g. PERP_ETH_USDC). Use it before placing or reviewing an order. Read-only.',
  },
  'market-orderbook': {
    title: 'Get market order book',
    description:
      'Get the order book for one symbol, including best bid/ask and depth. Use it to inspect liquidity or price limit orders. Read-only.',
  },
  kline: {
    title: 'Get candlestick data',
    description:
      'Get candlestick/kline data. type is one of 1m, 5m, 15m, 30m, 1h, 4h, 12h, 1d, 1w, 1mon; size defaults to 100 (max 1000). Use it for price history and chart context, not the latest quote (use market_price instead). Read-only.',
  },
  'order-place': {
    title: 'Place a perpetual order',
    description:
      'Place a perpetual-futures order. ALWAYS call with dry_run=true first to preview the exact request, then repeat with dry_run=false to execute. symbol must be uppercase (e.g. PERP_ETH_USDC). type is LIMIT, MARKET, IOC, FOK or POST_ONLY and is required for BUY/SELL orders. price is required for LIMIT, IOC, FOK and POST_ONLY. Short form: side=BID (market buy) or ASK (market sell), with no type or price. For Orderly Predict rounds use predict_buy/predict_sell instead. Set client_order_id to make retries idempotent. Returns the order object, including order_id.',
    required: ['symbol', 'side', 'quantity'],
  },
  'order-cancel': {
    title: 'Cancel an order',
    description:
      'Cancel one order by order_id. symbol is optional and auto-fetched when omitted. Use order_cancel_all only when the user explicitly asks to cancel every order. Call with dry_run=true to preview the DELETE request before executing.',
  },
  'order-cancel-all': {
    title: 'Cancel all orders',
    description:
      'Cancel every open order, optionally limited to one symbol. This is destructive and has no dry-run; prefer order_cancel for a single order unless the user explicitly asks to cancel all.',
  },
  'batch-order-place': {
    title: 'Place a batch of orders',
    description:
      'Place multiple perpetual-futures orders in one call instead of repeating order_place. Returns {"rows":[...]} with a per-order success flag and order_id or error_message. The MCP reports a partial failure as an error; inspect the rows for which orders were accepted.',
  },
  'batch-order-cancel': {
    title: 'Cancel a batch of orders',
    description:
      'Cancel multiple orders by ID in one call instead of repeating order_cancel. Returns per-order result rows; the MCP reports a partial failure as an error.',
  },
  'algo-order-place': {
    title: 'Place an algo order',
    description:
      'Place a STOP, TP_SL, POSITIONAL_TP_SL, TRAILING_STOP or BRACKET order; use order_place for plain limit or market orders. Conditional flags: STOP and BRACKET require trigger_price; TP_SL, POSITIONAL_TP_SL and BRACKET require tp_trigger_price and/or sl_trigger_price; TRAILING_STOP requires callback_rate (1-15% or 0.01-0.15). POSITIONAL_TP_SL requires quantity=0. Returns {"rows":[{"order_id":...}]}. Use algo_order_list to inspect active algo orders.',
  },
  'broker-status': {
    title: 'Get broker status',
    description:
      'Read DEX/broker registration status for an EVM address. address is required because the MCP runs non-interactively. Use it to check broker onboarding or fee-account status; requires CLI v2.1.1 or newer for DEX API authentication. Read-only.',
  },
  'positions-close': {
    title: 'Close a position',
    description:
      'Close a position with a reduce-only MARKET order. Omit quantity to close the full position; pass quantity for a partial close, after checking the current size with positions_list. Perpetual futures only — use predict_close for Orderly Predict. Preview with dry_run=true.',
  },
  leverage: {
    title: 'Set leverage',
    description:
      'Set leverage for a symbol. value is required. Use it only when the user asks to change leverage; preview a change with dry_run=true. Use leverage_get to read the current leverage without mutating.',
  },
  'predict-buy': {
    title: 'Buy Predict shares',
    description:
      'Buy UP or DOWN shares in an Orderly Predict round. Read the round symbol from predict_rounds — never construct or reuse one. price is in the selected direction (0.01-0.99); DOWN buys are sent to the UP book as SELL at 1-price. Only LIMIT, IOC and POST_ONLY. Preview with dry_run=true.',
  },
  'predict-sell': {
    title: 'Sell Predict shares',
    description:
      'Sell (reduce) an existing UP or DOWN Orderly Predict position. price is in the selected direction. Always reduce-only. Preview with dry_run=true.',
  },
  'predict-close': {
    title: 'Close a Predict position',
    description:
      'Close a full or partial Orderly Predict position with a protected IOC reduce-only order. Omit shares to close the full position. Positions below the round $1 minimum notional cannot be closed and settle at expiry. Preview with dry_run=true.',
  },
  'settle-pnl': {
    title: 'Settle PnL',
    description:
      'Settle PnL into the account balance. Use it when the user asks to settle PnL; the API allows one request every 10 minutes, and a second call returns a rate-limit error. Preview with dry_run=true.',
  },
  'faucet-account': {
    title: 'Request testnet USDC',
    description:
      'Request testnet USDC for the authenticated account. Use it to fund a testnet account after onboarding or while testing; the faucet is limited per account, and an exhausted limit is an account state, not a malformed request. Available in the full profile.',
  },
};
