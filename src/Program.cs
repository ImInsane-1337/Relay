using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;

var host = new RelayHost(args);
await host.App.StartAsync();
foreach (var link in host.Links)
    Console.WriteLine($"Ссылка Relay: {link}");
await host.App.WaitForShutdownAsync();

public sealed class RelayHost
{
    public WebApplication App { get; }
    public string[] Links { get; }

    public RelayHost(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        var port = builder.Configuration.GetValue("port", 5278);
        var local = builder.Configuration.GetValue("local", false);
        builder.WebHost.ConfigureKestrel(k => k.Listen(local ? IPAddress.Loopback : IPAddress.Any, port));
        App = builder.Build();
        var key = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        var addresses = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses)
            .Select(a => a.Address)
            .Where(a => !local && a.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a))
            .Append(IPAddress.Loopback).Distinct();
        Links = addresses.Select(ip => $"http://{ip}:{port}/#{key}").ToArray();

        App.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(15),
            KeepAliveTimeout = TimeSpan.FromSeconds(15) });
        App.Use(async (ctx, next) =>
        {
            ctx.Response.Headers["Cache-Control"] = "no-store";
            ctx.Response.Headers["Content-Security-Policy"] =
                "default-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'";
            await next();
        });

        foreach (var (file, mime) in new[] { ("index.html", "text/html"), ("app.js", "text/javascript"),
                     ("style.css", "text/css"), ("logo.svg", "image/svg+xml") })
        {
            App.MapGet(file == "index.html" ? "/" : "/" + file, () =>
                Results.Stream(typeof(RelayHost).Assembly.GetManifestResourceStream("Relay.wwwroot." + file)!, mime));
        }

        var room = new Room();
        App.MapGet("/socket", async context =>
        {
            if (!context.WebSockets.IsWebSocketRequest ||
                context.Request.Headers.Origin != $"http://{context.Request.Host}")
            {
                context.Response.StatusCode = 403;
                return;
            }
            using var socket = await context.WebSockets.AcceptWebSocketAsync();
            await room.Connect(socket, key, context.RequestAborted);
        });
    }
}
