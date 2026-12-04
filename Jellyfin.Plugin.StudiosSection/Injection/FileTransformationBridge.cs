using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;

namespace Jellyfin.Plugin.StudiosSection.Injection;

/// <summary>
/// Talks to the optional File Transformation plugin (https://github.com/IAmParadox27/jellyfin-plugin-file-transformation).
/// The plugin is loaded in another load context, so it is only reached by reflection, as documented by its author.
/// No compile time reference (not even to Newtonsoft.Json) is needed: the payload type is taken from the method signature.
/// </summary>
public class FileTransformationBridge
{
    /// <summary>
    /// The type exposing the File Transformation API.
    /// </summary>
    public const string PluginInterfaceTypeName = "Jellyfin.Plugin.FileTransformation.PluginInterface";

    private readonly Func<IEnumerable<Assembly>> _assemblies;

    /// <summary>
    /// Initializes a new instance of the <see cref="FileTransformationBridge"/> class.
    /// </summary>
    public FileTransformationBridge()
        : this(() => AssemblyLoadContext.All.SelectMany(context => context.Assemblies))
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="FileTransformationBridge"/> class.
    /// </summary>
    /// <param name="assemblies">Provides the loaded assemblies.</param>
    public FileTransformationBridge(Func<IEnumerable<Assembly>> assemblies)
    {
        _assemblies = assemblies;
    }

    /// <summary>
    /// Gets a value indicating whether the File Transformation plugin is loaded.
    /// </summary>
    public bool IsAvailable => FindPluginInterface() is not null;

    /// <summary>
    /// Registers a transformation.
    /// </summary>
    /// <param name="id">The transformation id.</param>
    /// <param name="fileNamePattern">Regex matching the transformed file.</param>
    /// <param name="callbackClass">The class holding the static callback.</param>
    /// <param name="callbackMethod">The static callback name.</param>
    /// <param name="error">The error, if any.</param>
    /// <returns><c>true</c> when registered.</returns>
    public bool TryRegister(Guid id, string fileNamePattern, Type callbackClass, string callbackMethod, out string? error)
    {
        ArgumentNullException.ThrowIfNull(callbackClass);
        var method = FindPluginInterface()?.GetMethod("RegisterTransformation", BindingFlags.Public | BindingFlags.Static);
        if (method is null)
        {
            error = "File Transformation plugin not found.";
            return false;
        }

        var json = JsonSerializer.Serialize(new Dictionary<string, string?>
        {
            ["id"] = id.ToString(),
            ["fileNamePattern"] = fileNamePattern,
            ["callbackAssembly"] = callbackClass.Assembly.FullName,
            ["callbackClass"] = callbackClass.FullName,
            ["callbackMethod"] = callbackMethod,
        });

        try
        {
            var payload = CreatePayload(method, json);
            method.Invoke(null, [payload]);
            error = null;
            return true;
        }
        catch (Exception ex)
        {
            error = (ex is TargetInvocationException ? ex.InnerException ?? ex : ex).Message;
            return false;
        }
    }

    /// <summary>
    /// Removes a transformation.
    /// </summary>
    /// <param name="id">The transformation id.</param>
    /// <returns><c>true</c> when removed.</returns>
    public bool TryRemove(Guid id)
    {
        var method = FindPluginInterface()?.GetMethod("RemoveTransformation", BindingFlags.Public | BindingFlags.Static);
        if (method is null)
        {
            return false;
        }

        try
        {
            method.Invoke(null, [id]);
            return true;
        }
#pragma warning disable CA1031 // A failure of the other plugin must never break this one.
        catch (Exception)
#pragma warning restore CA1031
        {
            return false;
        }
    }

    private static object? CreatePayload(MethodInfo method, string json)
    {
        var parameterType = method.GetParameters().Single().ParameterType;
        if (parameterType == typeof(string))
        {
            return json;
        }

        // Newtonsoft JObject.Parse(string), resolved from the assembly loaded by File Transformation.
        var parse = parameterType.GetMethod("Parse", BindingFlags.Public | BindingFlags.Static, [typeof(string)])
            ?? throw new InvalidOperationException($"Unsupported payload type {parameterType.FullName}.");
        return parse.Invoke(null, [json]);
    }

    private Type? FindPluginInterface()
    {
        foreach (var assembly in _assemblies())
        {
            if (assembly.IsDynamic || !(assembly.FullName?.Contains(".FileTransformation", StringComparison.Ordinal) ?? false))
            {
                continue;
            }

            var type = assembly.GetType(PluginInterfaceTypeName, false);
            if (type is not null)
            {
                return type;
            }
        }

        return null;
    }
}
