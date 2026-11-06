import type { ServerConfig } from './config.js';
import type { RunResult } from './cli/run.js';
import { textResult, type ToolResult } from './types.js';

/**
 * Some business rules are reported by the CLI as usage errors. Recognize the
 * important cases in the message so the caller gets an actionable hint even
 * when the exit code is generic.
 */
function contentHint(detail: string): string | null {
  const text = detail.toLowerCase();
  if (text.includes('faucet limit')) {
    return 'This account has reached its faucet limit. The testnet faucet is limited per account; use another funded account or wait for the limit to reset.';
  }
  if (text.includes('settle pnl') && text.includes('rate limit')) {
    return 'Settle PnL is limited to once every 10 minutes. Wait before retrying.';
  }
  if (text.includes('no pnl to settle')) {
    return 'There is no PnL to settle for this account. This is an account state, not a malformed request.';
  }
  if (text.includes('below the round minimum')) {
    const minimum = text.match(/round minimum ([\d.]+)/);
    const book = text.match(/up-book ([\d.]+)/);
    if (minimum && book) {
      const minNotional = Number(minimum[1]);
      const bookPrice = Number(book[1]);
      if (bookPrice > 0) {
        const shares = Math.ceil(minNotional / bookPrice);
        return `Increase shares to at least ${shares} at the current UP-book price to meet the round minimum notional. For DOWN orders the minimum is checked against the UP-book price.`;
      }
    }
    return 'Increase shares (or improve the price) to meet the round minimum notional. For DOWN orders the minimum is checked against the UP-book price.';
  }
  if (text.includes('no open predict position')) {
    return 'No open Predict position for this round. Read predict_rounds and positions_list({ product_type: "BINARY" }) to find it; positions below the $1 minimum can only settle at expiry.';
  }
  if (text.includes('exceed the position size')) {
    return 'The requested shares exceed the open position. Read positions_list({ product_type: "BINARY" }) and retry with the current size.';
  }
  if (text.includes('rate limit')) {
    return 'Rate limited. Wait before retrying; Settle PnL is limited to once every 10 minutes.';
  }
  if (text.includes('no open position')) {
    return 'No open position for this symbol. Read positions_list before retrying.';
  }
  return null;
}

function hintForExit(code: number, detail: string): string {
  if (detail.toLowerCase().includes('multiple accounts found')) {
    return 'Multiple accounts found. Pass account=<id> or set ORDERLY_MCP_ACCOUNT. See orderly://accounts for the full list.';
  }
  const content = contentHint(detail);
  if (content) return content;
  const apiError = /^(API Error|Error:)/i.test(detail);
  switch (code) {
    case 2:
      return apiError
        ? 'The API rejected the request. Read the message above and check the symbol, price, quantity and account state; use orderly_commands only if an argument name or enum is wrong.'
        : 'Invalid arguments. Call orderly_commands({ command: "<name>" }) for the exact argument spec.';
    case 3:
      return 'Authentication failed. Run `orderly auth-list` or set up an API key with the CLI outside the MCP.';
    case 4:
      return 'The exchange rejected the request. Check balance, leverage, symbol and price before retrying.';
    case 5:
      return 'Transient failure (rate limit, network or 5xx). Wait briefly before retrying.';
    default:
      return 'The CLI reported an error. Read the message above and check the account, symbol and order state.';
  }
}

function batchFailureSummary(parsed: unknown): string | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const rows = (parsed as { rows?: unknown }).rows;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const allHaveSuccess = rows.every(
    (row) =>
      typeof row === 'object' &&
      row !== null &&
      typeof (row as { success?: unknown }).success === 'boolean'
  );
  if (!allHaveSuccess) return null;
  const failed = rows.filter(
    (row) => (row as { success: boolean }).success === false
  );
  if (failed.length === 0) return null;
  const messages = failed.map((row) => {
    const value = row as { error_message?: unknown; message?: unknown };
    if (typeof value.error_message === 'string') return value.error_message;
    if (typeof value.message === 'string') return value.message;
    return 'unknown error';
  });
  return `Batch completed with ${failed.length} of ${rows.length} item(s) failed: ${messages.join(
    '; '
  )}`;
}

export function formatRunResult(
  result: RunResult,
  config: ServerConfig
): ToolResult {
  if (result.error) {
    return textResult(
      `Failed to run the orderly CLI: ${result.error}\n\nRun \`orderly-trading-mcp doctor\` to check the installation.`,
      true
    );
  }

  if (result.timedOut) {
    return textResult(
      `orderly did not finish within ${config.timeoutMs}ms and was terminated. Retry with a narrower query, or raise ORDERLY_MCP_TIMEOUT_MS.`,
      true
    );
  }

  if (result.exitCode !== 0) {
    const detail =
      result.stderr.trim() ||
      result.stdout.trim() ||
      `orderly exited with code ${result.exitCode} and no output.`;
    return textResult(
      `${detail}\n\n[exit code ${result.exitCode}] ${hintForExit(
        result.exitCode,
        detail
      )}`,
      true
    );
  }

  if (result.truncated) {
    return textResult(
      `Orderly output exceeded ${config.maxOutputChars} characters and was truncated. Narrow the query (smaller size/page/depth) or raise ORDERLY_MCP_MAX_OUTPUT.`,
      true
    );
  }

  const output = result.stdout.trim();
  if (output.length === 0) {
    const fallback = result.stderr.trim();
    return textResult(fallback.length > 0 ? fallback : '(no output)');
  }

  let text = output;
  try {
    const parsed: unknown = JSON.parse(output);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).success === false
    ) {
      return textResult(
        `The API returned success=false:\n${JSON.stringify(parsed)}`,
        true
      );
    }
    const batchFailure = batchFailureSummary(parsed);
    if (batchFailure) {
      return textResult(`${batchFailure}\n${JSON.stringify(parsed)}`, true);
    }
    text = JSON.stringify(parsed);
  } catch {
    // Not JSON (for example "No keys stored..."), return the text unchanged.
  }

  const stderr = result.stderr.trim();
  if (stderr.length > 0) {
    text += `\n\n[stderr]\n${stderr}`;
  }
  return textResult(text);
}
