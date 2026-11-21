const feedKey = "public-events";

export default {
    async fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (path !== "/events") return new Response("Not found", { status: 404 });
        if (request.method !== "GET") {
            return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
        }

        const body = await env.EVENT_FEED.get(feedKey);
        if (!body) return Response.json({ error: "Feed has not been published" }, { status: 503 });
        return new Response(body, {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-cache",
                "Access-Control-Allow-Origin": "*",
            },
        });
    },
};
