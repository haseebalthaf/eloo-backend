const toBool = (value, fallback = false) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
  }
  return fallback;
};

const parseList = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const normalizeValue = (value) => String(value || "").trim().toLowerCase();

const getHandshakeMode = () =>
  String(process.env.SENSOR_HANDSHAKE_MODE || "off").trim().toLowerCase();

const getPeerCertificate = (req) => {
  if (!req?.socket || typeof req.socket.getPeerCertificate !== "function") {
    return null;
  }
  const cert = req.socket.getPeerCertificate();
  return cert && Object.keys(cert).length ? cert : null;
};

const isProxyClientVerified = (req) => {
  const header = String(req.headers["x-client-verify"] || "")
    .trim()
    .toUpperCase();
  return header === "SUCCESS";
};

const getProxyClientCn = (req) => {
  const directCn = String(req.headers["x-client-cn"] || "").trim();
  if (directCn) return directCn;

  const dn = String(req.headers["x-client-dn"] || "");
  const match = dn.match(/CN=([^,\/]+)/i);
  return match ? match[1].trim() : "";
};

const normalizeFingerprint = (value) =>
  String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-F0-9]/g, "");

const sensorHandshake = (req, res, next) => {
  const mode = getHandshakeMode();
  if (mode === "off") return next();

  const trustProxy = toBool(process.env.SENSOR_MTLS_TRUST_PROXY, false);
  const allowedCns = parseList(process.env.SENSOR_ALLOWED_CERT_CNS).map((cn) =>
    cn.toLowerCase(),
  );
  const allowedFingerprints = parseList(
    process.env.SENSOR_ALLOWED_CERT_FINGERPRINTS,
  ).map((fp) => normalizeFingerprint(fp));
  const bindSensorIdToCertCn = toBool(
    process.env.SENSOR_BIND_SENSORID_TO_CERT_CN,
    false,
  );
  const requiredSensorIds = parseList(
    process.env.SENSOR_CERT_REQUIRED_SENSOR_IDS,
  ).map((sensorId) => normalizeValue(sensorId));

  const requestSensorId = String(
    req.body?.sensorId ||
      req.query?.sensorId ||
      req.query?.deviceId ||
      req.headers["x-sensor-id"] ||
      "",
  ).trim();
  const requestSensorIdNormalized = normalizeValue(requestSensorId);

  const certRequiredForSensorList =
    mode === "optional" &&
    requiredSensorIds.length > 0 &&
    requestSensorIdNormalized &&
    requiredSensorIds.includes(requestSensorIdNormalized);

  const cert = getPeerCertificate(req);
  const directClientVerified = !!(req.client && req.client.authorized && cert);
  const proxyClientVerified = trustProxy && isProxyClientVerified(req);

  const hasValidClientCert = directClientVerified || proxyClientVerified;
  if ((mode === "required" || certRequiredForSensorList) && !hasValidClientCert) {
    return res.status(401).json({
      success: false,
      error:
        "Client certificate is required for sensor endpoints. Configure mTLS on sensor device or proxy.",
    });
  }

  if (!hasValidClientCert) {
    return next();
  }

  const certCn = directClientVerified
    ? String(cert.subject?.CN || "").trim()
    : getProxyClientCn(req);
  const certFingerprint = directClientVerified
    ? normalizeFingerprint(cert.fingerprint256 || cert.fingerprint || "")
    : normalizeFingerprint(req.headers["x-client-cert-fingerprint"] || "");

  if (allowedCns.length && !allowedCns.includes(certCn.toLowerCase())) {
    return res.status(403).json({
      success: false,
      error: "Client certificate CN is not allowed for sensor handshake.",
    });
  }

  if (
    allowedFingerprints.length &&
    !allowedFingerprints.includes(certFingerprint)
  ) {
    return res.status(403).json({
      success: false,
      error: "Client certificate fingerprint is not allowed for sensor handshake.",
    });
  }

  if (
    bindSensorIdToCertCn &&
    requestSensorId &&
    certCn &&
    requestSensorId !== certCn
  ) {
    return res.status(403).json({
      success: false,
      error: "sensorId must match certificate CN for this endpoint.",
    });
  }

  req.sensorHandshake = {
    verified: true,
    via: directClientVerified ? "direct-mtls" : "proxy-mtls",
    certCn: certCn || null,
    certFingerprint: certFingerprint || null,
  };

  return next();
};

module.exports = sensorHandshake;