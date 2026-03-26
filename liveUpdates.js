const clients = new Set();

const writeEvent = (response, eventName, payload) => {
  response.write(`event: ${eventName}\n`);
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
};

const subscribeToFacilityEvents = (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  res.write(": connected\n\n");

  const client = { res };
  clients.add(client);

  writeEvent(res, "connected", {
    ok: true,
    timestamp: new Date().toISOString(),
  });

  const keepAliveId = setInterval(() => {
    res.write(": keep-alive\n\n");
  }, 25000);

  req.on("close", () => {
    clearInterval(keepAliveId);
    clients.delete(client);
  });
};

const broadcastFacilityUpdate = (payload) => {
  const eventPayload = {
    timestamp: new Date().toISOString(),
    ...payload,
  };

  clients.forEach((client) => {
    try {
      writeEvent(client.res, "facility-update", eventPayload);
    } catch (error) {
      clients.delete(client);
    }
  });
};

module.exports = {
  broadcastFacilityUpdate,
  subscribeToFacilityEvents,
};
