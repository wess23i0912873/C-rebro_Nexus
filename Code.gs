/**
 * CÉREBRO NEXUS — Google Apps Script Backend (v2.0)
 * 
 * Banco de dados baseado em Planilha Google com autenticação Google OAuth (GIS),
 * emissão de tokens de sessão HMAC-SHA256 com validade de 30 dias, sincronização
 * em três vias com LockService e isolamento para evolução multiusuário.
 */

// ─── ESTRUTURA DAS ABAS E CABEÇALHOS ───────────────────────────────────────────
const SHEETS = {
  accounts: {
    name: 'Accounts',
    headers: ['id', 'name', 'type', 'icon', 'image', 'balance', 'initialBalance'],
  },
  cards: {
    name: 'Cards',
    headers: [
      'id', 'name', 'owner', 'limitTotal', 'limitUsed', 'closingDay', 'dueDay', 'digits',
      'image', 'colorGradient', 'borderColor', 'accent',
    ],
  },
  transactions: {
    name: 'Transactions',
    headers: [
      'id', 'date', 'type', 'category', 'accountId', 'destinationAccountId',
      'payee', 'product', 'value', 'status', 'paymentMethod', 'cardId',
      'cardName', 'origin', 'purchaseId', 'installmentNumber',
      'installmentsTotal', 'installments', 'currentInstallment', 'installmentValue',
      'purchaseDate', 'totalPurchaseValue', 'description',
    ],
  },
  subscriptions: {
    name: 'Subscriptions',
    headers: ['id', 'name', 'type', 'emoji', 'value'],
  },
  categories: {
    name: 'Categories',
    headers: ['id', 'name', 'value', 'label', 'type', 'emoji'],
  },
};

// Duração da sessão: 30 dias em milissegundos
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_ERROR_MESSAGE = 'Autenticação inválida. Faça login novamente.';
const LAST_AUTH_DIAGNOSTIC_PROPERTY = 'NEXUS_LAST_AUTH_LOGIN_FAILURE';

/**
 * Cria ou garante a existência das abas e cabeçalhos na planilha ativa.
 * Pode ser executada manualmente uma vez no editor do Apps Script.
 */
function setupSpreadsheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (entity) {
    ensureSheet_(entity, spreadsheet);
  });
  Logger.log('Planilha configurada com sucesso!');
}

function showLastAuthDiagnostic() {
  const diagnostic = getScriptProperty_(LAST_AUTH_DIAGNOSTIC_PROPERTY);
  Logger.log(
    diagnostic
      ? 'LAST_AUTH_LOGIN_FAILURE: ' + diagnostic
      : 'LAST_AUTH_LOGIN_FAILURE: none recorded'
  );
  return diagnostic;
}

function testTokenInfoConnectivity() {
  const response = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=invalid-diagnostic-token',
    { muteHttpExceptions: true }
  );
  const result = 'http_' + response.getResponseCode();
  Logger.log('TOKENINFO_CONNECTIVITY: ' + result);
  return result;
}

/**
 * Endpoint GET autenticado: status da API para validação manual no navegador.
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    verifySessionToken_(params.sessionToken);
    return output_({
      success: true,
      message: 'Cérebro Nexus API online.',
      version: '2.0.0'
    });
  } catch (error) {
    return output_({ success: false, error: AUTH_ERROR_MESSAGE });
  }
}

/**
 * Endpoint POST: processa login, leitura e sincronização com CORS liberado.
 */
function doPost(e) {
  try {
    const rawContent = (e && e.postData && e.postData.contents) || '{}';
    const request = JSON.parse(rawContent);
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      throw new Error('Requisição inválida.');
    }
    const action = request.action;

    // Login é a única troca inicial: o ID token é validado no endpoint oficial do Google.
    if (action === 'login') {
      return handleLogin_(request.idToken);
    }

    // Todas as ações de dados exigem uma sessão HMAC válida.
    const sessionToken = request.sessionToken;
    const userEmail = verifySessionToken_(sessionToken);

    if (action !== 'read' && action !== 'sync') {
      throw new Error('Ação não permitida.');
    }

    const spreadsheet = getSpreadsheetForUser_(userEmail);

    if (action === 'read') {
      const lock = LockService.getScriptLock();
      lock.waitLock(30000);
      try {
        const data = {};
        Object.keys(SHEETS).forEach(function (entity) {
          data[entity] = readRecords_(entity, spreadsheet);
        });
        return output_({ success: true, data: data, email: userEmail });
      } finally {
        lock.releaseLock();
      }
    }

    if (action === 'sync') {
      const lock = LockService.getScriptLock();
      lock.waitLock(30000);
      try {
        applySync_(request.base, request.data, spreadsheet);
        // Retorna imediatamente o estado consolidado após a escrita sob o mesmo lock
        const updatedData = {};
        Object.keys(SHEETS).forEach(function (entity) {
          updatedData[entity] = readRecords_(entity, spreadsheet);
        });
        return output_({ success: true, data: updatedData, email: userEmail });
      } finally {
        lock.releaseLock();
      }
    }

    throw new Error('Ação não permitida.');
  } catch (error) {
    const message = error && error.isAuthenticationError
      ? AUTH_ERROR_MESSAGE
      : (error.message || String(error));
    return output_({ success: false, error: message });
  }
}

// ─── AUTENTICAÇÃO E SESSÃO (GOOGLE OAUTH + HMAC-SHA256) ───────────────────────

/**
 * Valida o Google ID token contra o endpoint oficial do Google OAuth2
 * e verifica se o e-mail está na lista de permissões.
 */
function handleLogin_(idToken) {
  try {
    if (typeof idToken !== 'string' || !idToken.trim()) {
      rejectLogin_('missing_token');
    }

    const clientId = getScriptProperty_('GOOGLE_CLIENT_ID').trim();
    if (!clientId) {
      rejectLogin_('client_id_missing');
    }

    let response;
    try {
      response = UrlFetchApp.fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken.trim()),
        { muteHttpExceptions: true }
      );
    } catch (error) {
      rejectLogin_('tokeninfo_' + classifyTokenInfoFetchError_(error));
    }

    const status = response && response.getResponseCode();
    if (status !== 200) {
      rejectLogin_('tokeninfo_http_' + (status || 'unknown'));
    }

    let tokenInfo;
    try {
      tokenInfo = JSON.parse(response.getContentText());
    } catch (error) {
      rejectLogin_('tokeninfo_invalid_json');
    }

    if (!tokenInfo || typeof tokenInfo !== 'object' || Array.isArray(tokenInfo)) {
      rejectLogin_('tokeninfo_invalid_response');
    }

    const validIssuers = ['https://accounts.google.com', 'accounts.google.com'];
    const expValue = tokenInfo.exp;
    const expSeconds = Number(expValue);
    const isEmailVerified = String(tokenInfo.email_verified).toLowerCase() === 'true';
    const userEmail = typeof tokenInfo.email === 'string'
      ? tokenInfo.email.trim().toLowerCase()
      : '';

    if (tokenInfo.aud !== clientId) {
      rejectLogin_('audience_mismatch');
    }
    if (validIssuers.indexOf(tokenInfo.iss) === -1) {
      rejectLogin_('issuer_mismatch');
    }
    if ((typeof expValue !== 'string' && typeof expValue !== 'number') || String(expValue).trim() === '') {
      rejectLogin_('expiration_missing');
    }
    if (!isFinite(expSeconds)) {
      rejectLogin_('expiration_invalid');
    }
    if (expSeconds * 1000 <= Date.now()) {
      rejectLogin_('token_expired');
    }
    if (!isEmailVerified) {
      rejectLogin_('email_unverified');
    }
    if (!userEmail) {
      rejectLogin_('email_missing');
    }

    try {
      checkEmailAllowed_(userEmail);
    } catch (error) {
      rejectLogin_('allowlist_rejected');
    }

    const sessionToken = createSessionToken_(userEmail);
    return output_({
      success: true,
      sessionToken: sessionToken,
      email: userEmail,
      name: typeof tokenInfo.name === 'string' ? tokenInfo.name : '',
      picture: typeof tokenInfo.picture === 'string' ? tokenInfo.picture : '',
      expiresAt: Date.now() + SESSION_DURATION_MS
    });
  } catch (error) {
    if (!error || !error.isAuthenticationError) {
      saveAuthDiagnostic_('internal_validation_error');
      Logger.log('AUTH_LOGIN_REJECTED: internal_validation_error');
    }
    throw authenticationError_();
  }
}

function rejectLogin_(reason) {
  saveAuthDiagnostic_(reason);
  Logger.log('AUTH_LOGIN_REJECTED: ' + reason);
  throw authenticationError_();
}

function classifyTokenInfoFetchError_(error) {
  const message = error && error.message
    ? String(error.message).toLowerCase()
    : '';

  if (/permission|authorization|authorisation|scope|not authorized|unauthorized/.test(message)) {
    return 'permission_denied';
  }
  if (/timeout|timed out|dns|network|connection|unreachable/.test(message)) {
    return 'network_error';
  }
  if (/quota|too many|rate limit/.test(message)) {
    return 'quota_or_rate_limited';
  }
  if (/invalid argument|malformed|url/.test(message)) {
    return 'invalid_request';
  }
  return 'request_failed';
}

function saveAuthDiagnostic_(reason) {
  try {
    PropertiesService.getScriptProperties().setProperty(
      LAST_AUTH_DIAGNOSTIC_PROPERTY,
      reason
    );
  } catch (error) {
    Logger.log('AUTH_DIAGNOSTIC_STORAGE_FAILED');
  }
}

/**
 * Cria um token de sessão assinado: base64Safe(payload) + '.' + base64Safe(assinaturaHMAC)
 */
function createSessionToken_(email) {
  const payload = {
    email: email.toLowerCase(),
    exp: Date.now() + SESSION_DURATION_MS,
    iat: Date.now()
  };

  const payloadJson = JSON.stringify(payload);
  const payloadB64 = Utilities.base64EncodeWebSafe(payloadJson);
  const secret = getSessionSecret_();

  const signatureBytes = Utilities.computeHmacSha256Signature(payloadB64, secret);
  const signatureB64 = Utilities.base64EncodeWebSafe(signatureBytes);

  return payloadB64 + '.' + signatureB64;
}

/**
 * Valida o token de sessão HMAC-SHA256. Retorna o e-mail se válido.
 */
function verifySessionToken_(sessionToken) {
  if (typeof sessionToken !== 'string' || !sessionToken) {
    throw authenticationError_();
  }

  const parts = sessionToken.split('.');
  if (
    parts.length !== 2 ||
    !isBase64UrlSegment_(parts[0]) ||
    !isBase64UrlSegment_(parts[1])
  ) {
    throw authenticationError_();
  }

  const payloadB64 = parts[0];
  const providedSignatureB64 = parts[1];

  let expectedSignatureBytes;
  try {
    const secret = getSessionSecret_();
    expectedSignatureBytes = Utilities.computeHmacSha256Signature(payloadB64, secret);
  } catch (error) {
    throw authenticationError_();
  }
  let providedSignatureBytes = [];
  try {
    providedSignatureBytes = Utilities.base64DecodeWebSafe(providedSignatureB64);
  } catch (error) {
    providedSignatureBytes = [];
  }
  if (!constantTimeEqualsBytes_(providedSignatureBytes, expectedSignatureBytes)) {
    throw authenticationError_();
  }

  let payload;
  try {
    const payloadBytes = Utilities.base64DecodeWebSafe(payloadB64);
    const payloadStr = Utilities.newBlob(payloadBytes).getDataAsString();
    payload = JSON.parse(payloadStr);
  } catch (error) {
    throw authenticationError_();
  }

  if (
    !payload ||
    typeof payload.email !== 'string' ||
    !payload.email.trim() ||
    typeof payload.exp !== 'number' ||
    !isFinite(payload.exp) ||
    payload.exp <= Date.now()
  ) {
    throw authenticationError_();
  }

  const userEmail = payload.email.trim().toLowerCase();
  checkEmailAllowed_(userEmail);
  return userEmail;
}

/**
 * Verifica se o e-mail está na lista ALLOWED_EMAILS das propriedades do script.
 */
function checkEmailAllowed_(email) {
  try {
    const rawAllowed = getScriptProperty_('ALLOWED_EMAILS');
    if (!rawAllowed) {
      throw authenticationError_();
    }

    const allowedList = rawAllowed
      .split(',')
      .map(function (item) { return item.trim().toLowerCase(); })
      .filter(Boolean);

    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || allowedList.indexOf(normalizedEmail) === -1) {
      throw authenticationError_();
    }
  } catch (error) {
    throw authenticationError_();
  }
}

function authenticationError_() {
  const error = new Error(AUTH_ERROR_MESSAGE);
  error.isAuthenticationError = true;
  return error;
}

function isBase64UrlSegment_(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(value);
}

/**
 * Obtém ou gera o segredo de assinatura da sessão (SESSION_SECRET).
 */
function getSessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SESSION_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + '-' + Utilities.getUuid() + '-' + Date.now();
    props.setProperty('SESSION_SECRET', secret);
  }
  return secret;
}

/**
 * Lê propriedade do Script de forma segura.
 */
function getScriptProperty_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}

/**
 * Compara os 32 bytes do HMAC-SHA256 sem sair no primeiro byte diferente.
 */
function constantTimeEqualsBytes_(provided, expected) {
  const providedBytes = provided && typeof provided.length === 'number' ? provided : [];
  const expectedBytes = expected && typeof expected.length === 'number' ? expected : [];
  let difference = providedBytes.length ^ expectedBytes.length;
  for (let i = 0; i < 32; i++) {
    const providedByte = i < providedBytes.length ? providedBytes[i] & 0xff : 0;
    const expectedByte = i < expectedBytes.length ? expectedBytes[i] & 0xff : 0;
    difference |= providedByte ^ expectedByte;
  }
  return difference === 0;
}

// ─── ISOLAMENTO PARA EVOLUÇÃO MULTIUSUÁRIO ───────────────────────────────────

/**
 * Retorna a planilha correspondente ao usuário autenticado.
 * 
 * NOTA DE ARQUITETURA MULTIUSUÁRIO (PREPARAÇÃO FUTURA):
 * Hoje esta função retorna sempre a planilha vinculada ao Apps Script (SpreadsheetApp.getActiveSpreadsheet()).
 * No futuro, para permitir que múltiplos usuários tenham suas próprias planilhas isoladas no Google Drive,
 * esta função poderá buscar ou criar dinamicamente uma planilha no Drive do proprietário nomeada com o e-mail do usuário.
 * 
 * @param {string} email - E-mail do usuário autenticado na sessão
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet} A planilha correspondente
 */
function getSpreadsheetForUser_(email) {
  return SpreadsheetApp.getActiveSpreadsheet();
}

// ─── SINCRONIZAÇÃO EM TRÊS VIAS (BASE / LOCAL / REMOTO) ───────────────────────

function applySync_(base, incoming, spreadsheet) {
  if (!base || !incoming) {
    throw new Error('Sincronização inválida: faltam os dados-base ou os dados atuais.');
  }

  Object.keys(SHEETS).forEach(function (entity) {
    if (!Array.isArray(base[entity]) || !Array.isArray(incoming[entity])) {
      throw new Error('Dados inválidos para a aba ' + SHEETS[entity].name + '.');
    }
  });

  Object.keys(SHEETS).forEach(function (entity) {
    const current = readRecords_(entity, spreadsheet);
    const merged = mergeRecords_(current, base[entity], incoming[entity]);
    writeRecords_(entity, merged, spreadsheet);
  });
}

function mergeRecords_(current, base, incoming) {
  if (base.length > 0 && current.length === 0 && incoming.length > 0) {
    return incoming.slice();
  }

  const currentById = indexRecords_(current);
  const baseById = indexRecords_(base);
  const incomingById = indexRecords_(incoming);

  Object.keys(baseById).forEach(function (id) {
    if (!Object.prototype.hasOwnProperty.call(incomingById, id)) {
      if (
        Object.prototype.hasOwnProperty.call(currentById, id) &&
        stableJson_(currentById[id]) === stableJson_(baseById[id])
      ) {
        delete currentById[id];
      }
    } else if (stableJson_(baseById[id]) !== stableJson_(incomingById[id])) {
      currentById[id] = Object.prototype.hasOwnProperty.call(currentById, id)
        ? mergeRecordFields_(baseById[id], currentById[id], incomingById[id])
        : incomingById[id];
    }
  });

  Object.keys(incomingById).forEach(function (id) {
    if (!Object.prototype.hasOwnProperty.call(baseById, id)) {
      currentById[id] = incomingById[id];
    }
  });

  const orderedIds = [];
  const seen = {};
  incoming.forEach(function (record) {
    const id = String(record.id);
    if (Object.prototype.hasOwnProperty.call(currentById, id) && !seen[id]) {
      orderedIds.push(id);
      seen[id] = true;
    }
  });
  Object.keys(currentById).forEach(function (id) {
    if (!seen[id]) orderedIds.push(id);
  });
  return orderedIds.map(function (id) { return currentById[id]; });
}

function mergeRecordFields_(base, remote, incoming) {
  const result = {};
  const keys = {};
  Object.keys(base).concat(Object.keys(remote), Object.keys(incoming)).forEach(function (key) {
    keys[key] = true;
  });

  Object.keys(keys).forEach(function (key) {
    if (key === 'id') {
      result[key] = incoming.id;
      return;
    }

    const hasBase = Object.prototype.hasOwnProperty.call(base, key);
    const hasRemote = Object.prototype.hasOwnProperty.call(remote, key);
    const hasIncoming = Object.prototype.hasOwnProperty.call(incoming, key);
    const baseValue = base[key];
    const remoteValue = remote[key];
    const incomingValue = incoming[key];
    const remoteChanged = hasRemote !== hasBase ||
      stableJson_(remoteValue) !== stableJson_(baseValue);
    const incomingChanged = hasIncoming !== hasBase ||
      stableJson_(incomingValue) !== stableJson_(baseValue);

    let source;
    if (!incomingChanged) {
      source = hasRemote ? 'remote' : 'none';
    } else if (!remoteChanged) {
      source = hasIncoming ? 'incoming' : 'none';
    } else if (hasRemote && !hasIncoming) {
      source = 'remote';
    } else {
      source = hasIncoming ? 'incoming' : 'none';
    }

    if (source === 'remote') {
      result[key] = remoteValue;
    } else if (source === 'incoming') {
      result[key] = incomingValue;
    }
  });

  return result;
}

function indexRecords_(records) {
  const result = {};
  records.forEach(function (record) {
    if (!record || record.id === undefined || record.id === null) {
      throw new Error('Todos os registros precisam ter um id.');
    }
    result[String(record.id)] = record;
  });
  return result;
}

function stableJson_(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson_).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ':' + stableJson_(value[key]);
    }).join(',') + '}';
  }
  return JSON.stringify(value);
}

function normalizeEntity_(entity) {
  if (!Object.prototype.hasOwnProperty.call(SHEETS, entity)) {
    throw new Error('Aba inválida.');
  }
  return entity;
}

// ─── LEITURA E ESCRITA NA PLANILHA ───────────────────────────────────────────

function ensureSheet_(entity, spreadsheet) {
  spreadsheet = spreadsheet || SpreadsheetApp.getActiveSpreadsheet();
  const config = SHEETS[normalizeEntity_(entity)];
  const sheet = spreadsheet.getSheetByName(config.name) || spreadsheet.insertSheet(config.name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, config.headers.length).setValues([config.headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readRecords_(entity, spreadsheet) {
  const sheet = ensureSheet_(entity, spreadsheet);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(String);
  return values.slice(1).filter(function (row) {
    return row.some(function (value) { return value !== ''; });
  }).map(function (row) {
    const record = {};
    headers.forEach(function (header, index) {
      if (!header) return;
      let value = row[index];
      if (value === '') return;
      if (typeof value === 'string' && value.indexOf(TYPED_CELL_PREFIX_) === 0) {
        try {
          const parsed = JSON.parse(value.slice(TYPED_CELL_PREFIX_.length));
          if (parsed && parsed.version === 1 && parsed.data) {
            value = decodeTypedValue_(parsed.data);
          }
        } catch (error) {
          // Preserva o conteúdo literal se a codificação estiver corrompida.
        }
      } else if (typeof value === 'string' && /^[\[{]/.test(value)) {
        try { value = JSON.parse(value); } catch (error) { /* Preserva texto comum */ }
      }
      record[header] = value;
    });
    return record;
  });
}

const TYPED_CELL_PREFIX_ = 'NEXUS_TYPED_V1:';
const MAX_SHEET_CELL_CHARACTERS_ = 50000;

function encodeTypedValue_(value, ancestors) {
  if (value === undefined) return { type: 'undefined' };
  if (value === null) return { type: 'null' };
  if (typeof value === 'string') return { type: 'string', value: value };
  if (typeof value === 'boolean') return { type: 'boolean', value: value };
  if (typeof value === 'number') {
    if (!isFinite(value)) throw new Error('Valores numéricos não finitos não podem ser gravados.');
    return { type: 'number', value: value };
  }
  if (typeof value !== 'object') {
    throw new Error('Tipo de valor não suportado para gravação na planilha.');
  }
  if (ancestors.indexOf(value) !== -1) {
    throw new Error('Não é possível gravar objetos circulares na planilha.');
  }

  ancestors.push(value);
  let encoded;
  if (Array.isArray(value)) {
    encoded = {
      type: 'array',
      value: value.map(function (item) { return encodeTypedValue_(item, ancestors); })
    };
  } else {
    encoded = {
      type: 'object',
      value: Object.keys(value).map(function (key) {
        return [key, encodeTypedValue_(value[key], ancestors)];
      })
    };
  }
  ancestors.pop();
  return encoded;
}

function decodeTypedValue_(encoded) {
  if (!encoded || typeof encoded.type !== 'string') throw new Error('Codificação inválida.');
  switch (encoded.type) {
    case 'undefined':
      return undefined;
    case 'null':
      return null;
    case 'string':
    case 'boolean':
    case 'number':
      return encoded.value;
    case 'array':
      if (!Array.isArray(encoded.value)) throw new Error('Codificação inválida.');
      return encoded.value.map(decodeTypedValue_);
    case 'object':
      if (!Array.isArray(encoded.value)) throw new Error('Codificação inválida.');
      const result = {};
      encoded.value.forEach(function (entry) {
        if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
          throw new Error('Codificação inválida.');
        }
        Object.defineProperty(result, entry[0], {
          value: decodeTypedValue_(entry[1]),
          enumerable: true,
          configurable: true,
          writable: true
        });
      });
      return result;
    default:
      throw new Error('Codificação inválida.');
  }
}

function writeRecords_(entity, records, spreadsheet) {
  const config = SHEETS[normalizeEntity_(entity)];
  if (!Array.isArray(records)) throw new Error('Os registros da aba devem ser uma lista.');
  const headers = config.headers.slice();
  records.forEach(function (record) {
    if (!record || record.id === undefined || record.id === null) {
      throw new Error('Todos os registros precisam ter um id.');
    }
    Object.keys(record).forEach(function (key) {
      if (headers.indexOf(key) === -1) headers.push(key);
    });
  });

  const values = [headers].concat(records.map(function (record, recordIndex) {
    return headers.map(function (header) {
      if (!Object.prototype.hasOwnProperty.call(record, header)) return '';
      const encoded = TYPED_CELL_PREFIX_ + JSON.stringify(
        { version: 1, data: encodeTypedValue_(record[header], []) }
      );
      if (encoded.length > MAX_SHEET_CELL_CHARACTERS_) {
        throw new Error(
          'O valor da aba ' + config.name + ', linha ' + (recordIndex + 2) +
          ', coluna "' + header + '" excede o limite de 50000 caracteres por célula do Google Sheets.'
        );
      }
      return encoded;
    });
  }));

  headers.forEach(function (header, index) {
    if (header.length > MAX_SHEET_CELL_CHARACTERS_) {
      throw new Error(
        'O cabeçalho da aba ' + config.name + ', coluna ' + (index + 1) +
        ' excede o limite de 50000 caracteres por célula do Google Sheets.'
      );
    }
  });

  spreadsheet = spreadsheet || SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(config.name) || spreadsheet.insertSheet(config.name);
  const previousLastRow = sheet.getLastRow();
  const previousLastColumn = sheet.getLastColumn();
  const previousContents = previousLastRow && previousLastColumn
    ? sheet.getRange(1, 1, previousLastRow, previousLastColumn).getValues()
    : [];
  const backupName = '_backup_' + entity;
  const backup = spreadsheet.getSheetByName(backupName) || spreadsheet.insertSheet(backupName);
  backup.clearContents();
  if (previousContents.length) {
    backup.getRange(
      1, 1, previousContents.length, previousContents[0].length
    ).setValues(previousContents);
  }
  backup.hideSheet();

  sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  SpreadsheetApp.flush();

  if (previousLastRow > values.length) {
    sheet.getRange(
      values.length + 1,
      1,
      previousLastRow - values.length,
      Math.max(previousLastColumn, headers.length)
    ).clearContent();
  }
  if (previousLastColumn > headers.length) {
    sheet.getRange(
      1,
      headers.length + 1,
      Math.max(previousLastRow, values.length),
      previousLastColumn - headers.length
    ).clearContent();
  }
  sheet.setFrozenRows(1);
}

function output_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
