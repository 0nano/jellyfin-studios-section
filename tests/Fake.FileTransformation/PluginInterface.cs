using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.Loader;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.FileTransformation
{
    /// <summary>
    /// Reproduces the public API of the File Transformation plugin and the way it invokes the callbacks
    /// (see Helpers/TransformationHelper.cs of the original plugin).
    /// </summary>
    public static class PluginInterface
    {
        private static readonly ConcurrentDictionary<Guid, JObject> s_transformations = new();
        private static readonly ConcurrentDictionary<Guid, Func<string, string>> s_otherCallbacks = new();
        private static long s_order;

        /// <summary>Gets or sets a value indicating whether the next registrations fail (plugin not ready).</summary>
        public static int FailNextRegistrations { get; set; }

        public static IReadOnlyDictionary<Guid, JObject> Transformations => s_transformations;

        public static void RegisterTransformation(JObject payload)
        {
            if (FailNextRegistrations > 0)
            {
                FailNextRegistrations--;
                throw new InvalidOperationException("File Transformation is not ready yet");
            }

            Guid id = Guid.Parse(payload["id"]!.Value<string>()!);
            payload["order"] = Interlocked.Increment(ref s_order);
            s_transformations[id] = payload;
        }

        /// <summary>Simulates the transformation of another plugin (e.g. Home Screen Sections on "index.html").</summary>
        public static void RegisterOtherPlugin(Guid id, string fileNamePattern, Func<string, string> callback)
        {
            s_transformations[id] = new JObject
            {
                { "id", id.ToString() },
                { "fileNamePattern", fileNamePattern },
                { "order", Interlocked.Increment(ref s_order) },
            };
            s_otherCallbacks[id] = callback;
        }

        public static void RemoveTransformation(Guid id)
        {
            s_transformations.TryRemove(id, out _);
        }

        public static void Reset()
        {
            s_transformations.Clear();
            s_otherCallbacks.Clear();
            FailNextRegistrations = 0;
        }

        /// <summary>
        /// Applies the registered transformations to a file, like the real plugin does when serving it
        /// (Infrastructure/WebFileTransformationService.cs): the transformations are grouped by their exact
        /// pattern and a single group runs: the pattern equal to the path first, otherwise the first matching regex.
        /// </summary>
        public static string Apply(string fileName, string contents)
        {
            List<IGrouping<string, JObject>> groups = s_transformations.Values
                .OrderBy(p => p["order"]!.Value<long>())
                .GroupBy(p => p["fileNamePattern"]!.Value<string>()!)
                .ToList();
            IGrouping<string, JObject>? pipeline = groups.FirstOrDefault(g => g.Key == fileName)
                ?? groups.FirstOrDefault(g => System.Text.RegularExpressions.Regex.IsMatch(fileName, g.Key));
            if (pipeline is null)
            {
                return contents;
            }

            foreach (JObject payload in pipeline)
            {
                if (s_otherCallbacks.TryGetValue(Guid.Parse(payload["id"]!.Value<string>()!), out Func<string, string>? callback))
                {
                    contents = callback(contents);
                    continue;
                }

                JObject obj = new JObject { { "contents", contents } };
                string callbackAssembly = payload["callbackAssembly"]!.Value<string>()!;
                Assembly assembly = AssemblyLoadContext.All
                    .FirstOrDefault(x => x.Assemblies.Select(y => y.FullName).Contains(callbackAssembly))?
                    .Assemblies.FirstOrDefault(x => x.FullName == callbackAssembly)
                    ?? throw new InvalidOperationException("Assembly not found " + callbackAssembly);
                Type type = assembly.GetType(payload["callbackClass"]!.Value<string>()!) ?? throw new InvalidOperationException("Type not found");
                MethodInfo method = type.GetMethod(payload["callbackMethod"]!.Value<string>()!) ?? throw new InvalidOperationException("Method not found");
                ParameterInfo[] parameters = method.GetParameters();
                object? paramObj = obj.ToObject(parameters[0].ParameterType);
                contents = (string)method.Invoke(null, new[] { paramObj })!;
            }

            return contents;
        }
    }
}
