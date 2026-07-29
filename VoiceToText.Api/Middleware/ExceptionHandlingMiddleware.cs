using System.Diagnostics;
using System.Net;
using VoiceToText.Api.DTOs;

namespace VoiceToText.Api.Middleware;

public sealed class ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (FileNotFoundException ex)
        {
            await WriteErrorAsync(context, ex, HttpStatusCode.NotFound);
        }
        catch (UnauthorizedAccessException ex)
        {
            await WriteErrorAsync(context, ex, HttpStatusCode.Forbidden);
        }
        catch (InvalidOperationException ex)
        {
            await WriteErrorAsync(context, ex, HttpStatusCode.BadRequest);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Unhandled API error.");
            await WriteErrorAsync(context, ex, HttpStatusCode.InternalServerError);
        }
    }

    private static async Task WriteErrorAsync(HttpContext context, Exception exception, HttpStatusCode statusCode)
    {
        context.Response.StatusCode = (int)statusCode;
        context.Response.ContentType = "application/json";
        var traceId = Activity.Current?.Id ?? context.TraceIdentifier;
        await context.Response.WriteAsJsonAsync(new ErrorResponse(exception.Message, traceId));
    }
}
